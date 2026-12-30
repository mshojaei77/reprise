import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { performance } from 'node:perf_hooks';
import pg from 'pg';

const width = 384;
const warmSampleCount = 30;
const assets = process.env.REPRISE_ASSET_DIR;
const baseUrl = process.env.WATCHIFY_ARTWORK_BASE_URL || 'http://127.0.0.1:3000';
const cacheWritesAllowed = process.env.REPRISE_ARTWORK_DELIVERY_CACHE_WRITE !== 'false';
const targetVariantKey = process.env.WATCHIFY_ARTWORK_VARIANT_KEY || null;
const hash = value => createHash('sha256').update(value).digest('hex');

function isImage(bytes) {
  return bytes.subarray(0, 4).toString() === 'RIFF' && bytes.subarray(8, 12).toString() === 'WEBP'
    || bytes.subarray(0, 3).toString('hex') === 'ffd8ff'
    || bytes.subarray(0, 8).toString('hex') === '89504e470d0a1a0a';
}

function percentile(values, quantile) {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.ceil(quantile * sorted.length) - 1)];
}

async function request(url) {
  const started = performance.now();
  const response = await fetch(url, {
    cache: 'no-store',
    signal: AbortSignal.timeout(10_000),
  });
  const bytes = Buffer.from(await response.arrayBuffer());
  return {
    status: response.status,
    type: response.headers.get('content-type'),
    bytes: bytes.length,
    validImage: isImage(bytes),
    elapsedMs: performance.now() - started,
  };
}

if (!assets) throw new Error('REPRISE_ASSET_DIR is required.');

const client = new pg.Client({
  connectionString: process.env.DATABASE_URL || `postgresql://reprise:${encodeURIComponent(process.env.POSTGRES_PASSWORD)}` +
    `@${process.env.REPRISE_DB_HOST || 'db'}:5432/${encodeURIComponent(process.env.REPRISE_DB_NAME || 'reprise')}`,
});
await client.connect();

try {
  const result = await client.query(`SELECT provider, payload->>'posterUrl' AS source
    FROM media_provider_metadata
    WHERE provider IN ('tmdb', 'omdb')
      AND payload->>'posterUrl' LIKE 'https://%'
    ORDER BY provider, media_id LIMIT 100`);
  let fixture;
  let firstRequest;

  for (const row of result.rows.slice(0, 20)) {
    let source;
    try { source = new URL(row.source); } catch { continue; }
    if (!['image.tmdb.org', 'm.media-amazon.com'].includes(source.hostname)) continue;
    if (source.hostname === 'image.tmdb.org') {
      source.pathname = source.pathname.replace(/^\/t\/p\/(?:w\d+|original)\//, '/t/p/w780/');
    }
    const deliverySource = source.toString();
    const variantKey = hash(`${deliverySource}#webp-v2-${width}`);
    if (targetVariantKey && variantKey !== targetVariantKey) continue;
    const sourceCachedOnDisk = existsSync(`${assets}/${hash(row.source)}`);
    const variantFilePresentBefore = existsSync(`${assets}/${variantKey}`);
    if (!sourceCachedOnDisk || (!targetVariantKey && cacheWritesAllowed && variantFilePresentBefore)) continue;
    const url = `${baseUrl}/api/assets?` + new URLSearchParams({
      url: row.source,
      v: '2',
      w: String(width),
      type: 'poster',
      p: '1',
    });
    const sample = await request(url);
    if (sample.status === 200 && sample.validImage && sample.bytes > 0) {
      fixture = {
        provider: row.provider,
        url,
        variantKey,
        sourceCachedOnDisk,
        variantFilePresentBefore,
      };
      firstRequest = sample;
      break;
    }
  }

  if (!fixture || !firstRequest) {
    console.log(JSON.stringify({ kind: 'local-artwork-delivery', pass: false, reason: 'no reachable catalog image fixture' }));
    process.exitCode = 1;
  } else {
    let variantFilePresentAfter = fixture.variantFilePresentBefore;
    if (cacheWritesAllowed) {
      const deadline = Date.now() + 10_000;
      while (!variantFilePresentAfter && Date.now() < deadline) {
        variantFilePresentAfter = existsSync(`${assets}/${fixture.variantKey}`);
        if (!variantFilePresentAfter) await new Promise(resolve => setTimeout(resolve, 100));
      }
    }
    const warm = [];
    for (let index = 0; index < warmSampleCount; index++) warm.push(await request(fixture.url));
    const times = warm.map(item => item.elapsedMs);
    const failures = warm.filter(item => item.status !== 200 || !item.validImage).length;
    const p95Ms = percentile(times, 0.95);
    const pass = failures === 0 && p95Ms < 30 && (!cacheWritesAllowed || variantFilePresentAfter);
    console.log(JSON.stringify({
      kind: 'local-artwork-delivery',
      provider: fixture.provider,
      firstVariantRequest: {
        status: firstRequest.status,
        type: firstRequest.type,
        bytes: firstRequest.bytes,
        validImage: firstRequest.validImage,
        elapsedMs: Math.round(firstRequest.elapsedMs * 100) / 100,
        sourceCachedOnDisk: fixture.sourceCachedOnDisk,
        variantFilePresentBefore: fixture.variantFilePresentBefore,
        variantFilePresentAfter,
      },
      variantKey: fixture.variantKey,
      warmSamples: warmSampleCount,
      warmFailures: failures,
      warmMedianMs: Math.round(percentile(times, 0.5) * 100) / 100,
      warmP95Ms: Math.round(p95Ms * 100) / 100,
      warmMaxMs: Math.round(Math.max(...times) * 100) / 100,
      budgetMs: 30,
      cacheWritesAllowed,
      pass,
    }));
    if (!pass) process.exitCode = 1;
  }
} finally {
  await client.end();
}
