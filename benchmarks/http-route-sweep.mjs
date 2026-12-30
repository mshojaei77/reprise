import { readFile } from 'node:fs/promises';
import { performance } from 'node:perf_hooks';
import { resolve } from 'node:path';

const baseUrl = new URL(process.env.WATCHIFY_BASE_URL || 'http://127.0.0.1:4173');
const samples = boundedInteger(process.env.WATCHIFY_PERF_SAMPLES, 10, 1, 100);
const firstResponseBudgetMs = boundedNumber(process.env.WATCHIFY_FIRST_HTTP_RESPONSE_BUDGET_MS, 1500, 1, 60_000);
const warmP95BudgetMs = boundedNumber(process.env.WATCHIFY_WARM_HTTP_RESPONSE_P95_BUDGET_MS, 1500, 1, 60_000);
const allowIncomplete = process.argv.includes('--allow-incomplete');
const manifestPath = resolve(process.env.WATCHIFY_APP_PATHS_MANIFEST || '.next/server/app-paths-manifest.json');
const fixtures = {
  '/catalog/[id]': 'WATCHIFY_BENCH_CATALOG_ID',
  '/library/collections/[id]': 'WATCHIFY_BENCH_COLLECTION_ID',
  '/movie/[id]': 'WATCHIFY_BENCH_MOVIE_ID',
  '/tv/[id]': 'WATCHIFY_BENCH_TV_ID',
};
const allowedStatusCodes = {
  '/library/collections/[id]': [200, 307],
  '/movie/[id]': [308],
  '/tv/[id]': [308],
  '/quick-add': [200, 307],
  '/settings': [200, 307],
};
const requiredBodyMarkers = {
  '/library/collections/[id]': 'NEXT_REDIRECT',
};

function boundedInteger(value, fallback, min, max) {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed >= min && parsed <= max ? parsed : fallback;
}

function boundedNumber(value, fallback, min, max) {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= min && parsed <= max ? parsed : fallback;
}

function percentile(values, quantile) {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.ceil(quantile * sorted.length) - 1)];
}

function fixturePath(pattern) {
  if (pattern === '/cinema/[mode]') {
    const mode = process.env.WATCHIFY_BENCH_CINEMA_MODE || 'weekly';
    return `/cinema/${encodeURIComponent(mode)}`;
  }
  const envName = fixtures[pattern];
  if (!envName) return pattern;
  const id = process.env[envName]?.trim() ||
    (pattern === '/library/collections/[id]' ? '00000000-0000-4000-8000-000000000001' : '');
  return id ? pattern.replace('[id]', encodeURIComponent(id)) : null;
}

async function request(path, expectedBodyMarker) {
  const started = performance.now();
  const response = await fetch(new URL(path, baseUrl), {
    cache: 'no-store',
    redirect: 'manual',
    headers: { accept: 'text/html' },
    signal: AbortSignal.timeout(15_000),
  });
  const headersAt = performance.now();
  let bytes = 0;
  const bodyChunks = expectedBodyMarker ? [] : null;
  for await (const chunk of response.body ?? []) {
    bytes += chunk.length;
    bodyChunks?.push(chunk);
  }
  const bodyMarkerFound = bodyChunks
    ? Buffer.concat(bodyChunks).includes(Buffer.from(expectedBodyMarker))
    : null;
  return {
    status: response.status,
    ttfbMs: headersAt - started,
    responseMs: performance.now() - started,
    bytes,
    bodyMarkerFound,
  };
}

async function runRoute(pattern) {
  const path = fixturePath(pattern);
  if (!path) {
    return { route: pattern, state: 'missing_fixture', fixture: fixtures[pattern] };
  }

  const expectedBodyMarker = requiredBodyMarkers[pattern];
  const first = await request(path, expectedBodyMarker);
  const warm = [];
  for (let index = 0; index < samples; index++) warm.push(await request(path, expectedBodyMarker));
  const ttfb = warm.map(item => item.ttfbMs);
  const response = warm.map(item => item.responseMs);
  const statusCounts = Object.fromEntries([...new Set(warm.map(item => item.status))]
    .map(status => [status, warm.filter(item => item.status === status).length]));
  const expectedStatuses = allowedStatusCodes[pattern] ?? [200];
  const warmResponseP95Ms = percentile(response, 0.95);
  const failedStatuses = warm.filter(item => !expectedStatuses.includes(item.status)).length +
    (expectedStatuses.includes(first.status) ? 0 : 1);
  const bodyMarkerMisses = expectedBodyMarker
    ? warm.filter(item => !item.bodyMarkerFound).length + (first.bodyMarkerFound ? 0 : 1)
    : 0;
  const budgets = {
    firstHttpResponseUnderBudget: first.responseMs < firstResponseBudgetMs,
    warmHttpResponseP95UnderBudget: warmResponseP95Ms < warmP95BudgetMs,
    allRequestsExpectedStatus: failedStatuses === 0,
    expectedRouteResponseShape: bodyMarkerMisses === 0,
  };

  return {
    route: pattern,
    state: 'measured',
    fixtureMode: pattern === '/library/collections/[id]'
      ? process.env.WATCHIFY_BENCH_COLLECTION_ID
        ? 'configured ID; unauthenticated redirect only'
        : 'sentinel UUID; unauthenticated redirect only'
      : fixtures[pattern]
        ? 'configured catalog fixture'
        : pattern === '/cinema/[mode]'
          ? 'default cinema mode'
          : 'static route',
    expectedStatuses,
    expectedBodyMarker: expectedBodyMarker ?? null,
    firstBodyMarkerFound: first.bodyMarkerFound,
    warmBodyMarkerMisses: bodyMarkerMisses,
    firstRequest: {
      status: first.status,
      responseMs: round(first.responseMs),
      responseBytes: first.bytes,
    },
    warmRequests: samples,
    statusCounts,
    warmTtfbMedianMs: round(percentile(ttfb, 0.5)),
    warmTtfbP95Ms: round(percentile(ttfb, 0.95)),
    warmResponseMedianMs: round(percentile(response, 0.5)),
    warmResponseP95Ms: round(warmResponseP95Ms),
    budgets,
  };
}

function round(value) {
  return Math.round(value * 100) / 100;
}

const manifest = JSON.parse(await readFile(manifestPath, 'utf8'));
const routes = Object.keys(manifest)
  .filter(key => key.endsWith('/page') && !key.startsWith('/_'))
  .map(key => key.slice(0, -'/page'.length) || '/')
  .sort();
const results = [];
for (const route of routes) {
  try {
    results.push(await runRoute(route));
  } catch (error) {
    results.push({
      route,
      state: 'request_error',
      error: error instanceof Error ? error.name : 'UnknownError',
    });
  }
}

const measured = results.filter(result => result.state === 'measured');
const missing = results.filter(result => result.state !== 'measured');
const budgetFailures = measured.flatMap(result => Object.entries(result.budgets)
  .filter(([, passed]) => !passed)
  .map(([budget]) => `${result.route}:${budget}`));
const fullInventoryMeasured = routes.length > 0 && missing.length === 0;
const pass = fullInventoryMeasured && budgetFailures.length === 0;
const report = {
  kind: 'local-http-route-sweep',
  baseOrigin: baseUrl.origin,
  samplesPerRoute: samples,
  budgets: {
    firstHttpResponseMs: firstResponseBudgetMs,
    warmHttpResponseP95Ms: warmP95BudgetMs,
  },
  routeCount: routes.length,
  measuredRoutes: measured.length,
  unmeasuredRoutes: missing,
  budgetFailures,
  pass,
  limitation: 'HTTP response timing is not browser navigation, primary render, interaction, or visual-readiness timing.',
  results,
};

console.log(JSON.stringify(report, null, 2));
if (!allowIncomplete && !fullInventoryMeasured) process.exitCode = 2;
else if (budgetFailures.length) process.exitCode = 1;
