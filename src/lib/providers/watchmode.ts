import { safeFetch } from '../services/safe-fetch.ts';
import { providerMetadataTtlDays } from './policy.ts';
import { providerFailure, type ProviderCallResult } from './contracts.ts';

export type WatchmodeSource = {
  sourceId: number;
  name: string;
  type: string;
  region: string;
  webUrl: string;
  format: string | null;
  price: string | null;
  seasons: number | null;
  episodes: number | null;
};

export type WatchmodeAvailability = {
  sources: WatchmodeSource[];
  checkedAt: string;
  cacheUntil: string;
  creditCost: 2;
  quota: number | null;
  quotaUsed: number | null;
};

export type WatchmodeFetcher = (
  input: RequestInfo | URL,
  init: RequestInit & { maxBytes?: number },
  allowedHosts: readonly string[],
) => Promise<Response>;

const IMDB_ID = /^tt\d{7,10}$/;
const WATCHMODE_HOST = 'api.watchmode.com';

function retryAfter(response: Response) {
  const value = response.headers.get('retry-after');
  const seconds = Number(value);
  const parsed = Number.isFinite(seconds) ? seconds * 1000 : value ? Date.parse(value) - Date.now() : 0;
  return Math.min(60 * 60 * 1000, Math.max(1000, Number.isFinite(parsed) && parsed > 0 ? parsed : 5000));
}

function safeWebUrl(value: unknown) {
  if (typeof value !== 'string' || value.length > 2048) return null;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password ? url.toString() : null;
  } catch {
    return null;
  }
}

function safeText(value: unknown, limit = 160) {
  return typeof value === 'string' && value.trim() ? value.trim().slice(0, limit) : null;
}

function safeCount(value: unknown) {
  return Number.isSafeInteger(value) && Number(value) >= 0 ? Number(value) : null;
}

function safePrice(value: unknown) {
  if (typeof value === 'number' && Number.isFinite(value) && value >= 0) return value.toFixed(2);
  if (typeof value === 'string') return value.trim().slice(0, 40) || null;
  if (value && typeof value === 'object') {
    const record = value as Record<string, unknown>;
    const amount = record.amount ?? record.value;
    const currency = safeText(record.currency, 8);
    if (typeof amount === 'number' && Number.isFinite(amount) && amount >= 0) {
      return currency ? currency + ' ' + amount.toFixed(2) : amount.toFixed(2);
    }
  }
  return null;
}

function normalizeSource(value: unknown): WatchmodeSource | null {
  if (!value || typeof value !== 'object') return null;
  const item = value as Record<string, unknown>;
  const sourceId = safeCount(item.source_id);
  const name = safeText(item.name);
  const type = safeText(item.type, 32);
  const region = safeText(item.region, 3)?.toUpperCase() ?? null;
  const webUrl = safeWebUrl(item.web_url);
  if (sourceId === null || !name || !type || !region || !webUrl) return null;
  return {
    sourceId,
    name,
    type,
    region,
    webUrl,
    format: safeText(item.format, 60),
    price: safePrice(item.price),
    seasons: safeCount(item.seasons),
    episodes: safeCount(item.episodes),
  };
}

export function parseWatchmodeAvailability(value: unknown): WatchmodeAvailability | null {
  if (!value || typeof value !== 'object') return null;
  const record = value as Record<string, unknown>;
  const checkedAt = safeText(record.checkedAt, 64);
  const cacheUntil = safeText(record.cacheUntil, 64);
  if (!checkedAt || !cacheUntil || !Number.isFinite(Date.parse(checkedAt)) || !Number.isFinite(Date.parse(cacheUntil))
    || Date.parse(cacheUntil) <= Date.now() || !Array.isArray(record.sources)) return null;
  const sources = record.sources.flatMap(item => {
    if (!item || typeof item !== 'object') return [];
    const source = item as Record<string, unknown>;
    const webUrl = safeWebUrl(source.webUrl);
    const sourceId = safeCount(source.sourceId);
    const name = safeText(source.name);
    const type = safeText(source.type, 32);
    const region = safeText(source.region, 3)?.toUpperCase() ?? null;
    if (sourceId === null || !name || !type || !region || !webUrl) return [];
    return [{ sourceId, name, type, region, webUrl, format: safeText(source.format, 60),
      price: safeText(source.price, 40), seasons: safeCount(source.seasons), episodes: safeCount(source.episodes) }];
  }).slice(0, 250);
  return {
    sources,
    checkedAt,
    cacheUntil,
    creditCost: 2,
    quota: safeCount(record.quota),
    quotaUsed: safeCount(record.quotaUsed),
  };
}

export async function requestWatchmodeSources(
  imdbId: string,
  apiKey: string | undefined,
  fetcher: WatchmodeFetcher = safeFetch,
): Promise<ProviderCallResult<WatchmodeAvailability>> {
  if (!apiKey?.trim()) return providerFailure('watchmode', 'authentication_required', { code: 'missing_api_key' });
  if (!IMDB_ID.test(imdbId)) return providerFailure('watchmode', 'not_found', { code: 'invalid_imdb_id' });
  const url = new URL('https://' + WATCHMODE_HOST + '/v1/title/' + imdbId + '/sources/');
  try {
    const response = await fetcher(url, {
      method: 'GET',
      redirect: 'error',
      headers: { Accept: 'application/json', 'X-API-Key': apiKey.trim() },
      signal: AbortSignal.timeout(10_000),
      maxBytes: 2 * 1024 * 1024,
    }, [WATCHMODE_HOST]);
    if (response.status === 404) return providerFailure('watchmode', 'not_found', { code: 'http_404' });
    if (response.status === 401) return providerFailure('watchmode', 'authentication_failed', { code: 'http_401' });
    if (response.status === 403) return providerFailure('watchmode', 'permission_required', { code: 'http_403' });
    if (response.status === 429) return providerFailure('watchmode', 'rate_limited', {
      code: 'http_429',
      retryAfterMs: retryAfter(response),
    });
    if (!response.ok) return providerFailure('watchmode', 'temporary_failure', { code: 'http_' + response.status });
    let body: unknown;
    try { body = await response.json() as unknown; }
    catch { return providerFailure('watchmode', 'invalid_response', { code: 'invalid_json' }); }
    const rawSources = Array.isArray(body) ? body
      : body && typeof body === 'object' && Array.isArray((body as Record<string, unknown>).sources)
        ? (body as Record<string, unknown>).sources as unknown[] : null;
    if (!rawSources) return providerFailure('watchmode', 'invalid_response', { code: 'sources_not_array' });
    const sources = rawSources.flatMap(item => {
      const source = normalizeSource(item);
      return source ? [source] : [];
    }).slice(0, 250);
    const now = new Date();
    const ttlDays = providerMetadataTtlDays('watchmode') ?? 30;
    return {
      status: 'success',
      provider: 'watchmode',
      value: {
        sources,
        checkedAt: now.toISOString(),
        cacheUntil: new Date(now.getTime() + ttlDays * 86_400_000).toISOString(),
        creditCost: 2,
        quota: Number(response.headers.get('x-account-quota')) || null,
        quotaUsed: Number(response.headers.get('x-account-quota-used')) || null,
      },
    };
  } catch (error) {
    const code = error instanceof Error && 'cause' in error && error.cause instanceof Error && 'code' in error.cause
      ? String(error.cause.code) : error instanceof Error ? error.name : 'network_failure';
    return providerFailure('watchmode', 'temporary_failure', { code: code.slice(0, 80) });
  }
}

export async function probeWatchmode(apiKey: string | undefined, fetcher: WatchmodeFetcher = safeFetch) {
  if (!apiKey?.trim()) return 'authentication_required' as const;
  try {
    const response = await fetcher('https://' + WATCHMODE_HOST + '/v1/regions/', {
      method: 'GET',
      redirect: 'error',
      headers: { Accept: 'application/json', 'X-API-Key': apiKey.trim() },
      signal: AbortSignal.timeout(8000),
      maxBytes: 512 * 1024,
    }, [WATCHMODE_HOST]);
    if (response.status === 401) return 'authentication_required' as const;
    if (response.status === 403) return 'permission_required' as const;
    if (response.status === 429) return 'rate_limited' as const;
    if (!response.ok) return 'unavailable' as const;
    const body = await response.json() as unknown;
    return Array.isArray(body) ? 'healthy' as const : 'invalid_response' as const;
  } catch {
    return 'unavailable' as const;
  }
}
