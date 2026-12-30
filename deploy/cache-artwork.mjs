import { createHash, randomUUID } from 'node:crypto';
import { mkdir, open, readFile, readdir, rename, stat, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { connect } from './database.mjs';
import { normalizeArtworkSource, artworkContentType } from '../src/lib/media/artwork-source.ts';
import { omdbPosterUrl } from '../src/lib/media/images.ts';
import { artworkRetryDelayMs, classifyArtworkFailure, providerRecovered, shouldRequeueArtworkJob } from '../src/lib/media/artwork-recovery.ts';
import { getTvmazeEpisodes, lookupTvmazeShowByImdb } from '../src/lib/services/tvmaze.ts';
import { traktAdapter, watchmodeAdapter } from '../src/lib/providers/adapters.ts';
import { safeFetch } from '../src/lib/services/safe-fetch.ts';
import { providerCanCacheArtwork, providerCanPersistMetadata } from '../src/lib/providers/policy.ts';

const root = process.env.REPRISE_ASSET_DIR || path.resolve('data/assets');
const statePath = path.join(root, '.artwork-cache-state.json');
const deliveryStatePath = path.join(root, '.delivery-v2.json');
const maxFileBytes = Number(process.env.REPRISE_ARTWORK_MAX_BYTES) || 10 * 1024 * 1024;
const cacheBudgetCeiling = Number(process.env.REPRISE_ARTWORK_CACHE_MAX_BYTES) || 2 * 1024 * 1024 * 1024;
const sharedCacheLimitMb = Number(process.env.ARTWORK_CACHE_MAX_MB);
let maxCacheBytes = Number.isFinite(sharedCacheLimitMb) && sharedCacheLimitMb > 0
  ? Math.min(Math.floor(sharedCacheLimitMb * 1024 * 1024), cacheBudgetCeiling)
  : cacheBudgetCeiling;
const maxCacheFiles = Number(process.env.REPRISE_ARTWORK_CACHE_MAX_FILES) || 50000;
const omdbDailyLimit = Math.min(900, Math.max(1, Number(process.env.REPRISE_OMDB_DAILY_LIMIT) || 700));
const omdbConcurrency = Math.min(4, Math.max(1, Number(process.env.REPRISE_OMDB_CONCURRENCY) || 3));
const artworkConcurrency = Math.min(4, Math.max(1, Number(process.env.REPRISE_ARTWORK_CONCURRENCY) || 3));
let stateWriteChain = Promise.resolve();
let databaseWriteChain = Promise.resolve();
let cacheUsageSnapshot = null;

function artworkCacheKey(source) {
  const normalized = normalizeArtworkSource(source);
  if (!normalized) throw new Error('Unsupported artwork source.');
  return createHash('sha256').update(normalized).digest('hex');
}

function parseArgs(args) {
  const options = { limit: 50, watch: false, sourceUrl: null, fixtureDir: null, priorityMediaIds: [] };
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];
    if (arg === '--watch') options.watch = true;
    else if (arg === '--limit') options.limit = Number(args[++i]);
    else if (arg === '--source-url') options.sourceUrl = args[++i];
    else if (arg === '--fixture-dir') options.fixtureDir = args[++i];
    else if (arg === '--priority-media-id') options.priorityMediaIds.push(args[++i]);
    else throw new Error(`Unknown option: ${arg}`);
  }
  if (!Number.isInteger(options.limit) || options.limit < 1 || options.limit > 500) throw new Error('--limit must be from 1 through 500.');
  if (options.priorityMediaIds.some(id => !/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(id ?? ''))) {
    throw new Error('--priority-media-id must be a media UUID.');
  }
  if (options.fixtureDir && !options.sourceUrl) throw new Error('--fixture-dir requires --source-url.');
  if (options.sourceUrl && !normalizeArtworkSource(options.sourceUrl)) throw new Error('Unsupported --source-url.');
  return options;
}

async function loadState() {
  try {
    const state = JSON.parse(await readFile(statePath, 'utf8'));
    state.jobs ??= {};
    state.assets ??= {};
    state.providers ??= {};
    state.omdb ??= { day: '', requests: 0, checked: {}, failures: {} };
    state.watchmode ??= { period: '', creditsUsed: 0, quota: null, quotaUsed: null };
    return state;
  }
  catch (error) {
    if (error.code === 'ENOENT') return { version: 1, jobs: {}, assets: {}, providers: {},
      omdb: { day: '', requests: 0, checked: {}, failures: {} },
      watchmode: { period: '', creditsUsed: 0, quota: null, quotaUsed: null } };
    throw new Error(`Artwork state cannot be read (${error.name}).`);
  }
}

function saveState(state) {
  const write = stateWriteChain.then(async () => {
    const temporary = `${statePath}.${process.pid}.${randomUUID()}.tmp`;
    await writeFile(temporary, JSON.stringify(state), { flag: 'wx', mode: 0o640 });
    const file = await open(temporary, 'r+');
    try { await file.sync(); } finally { await file.close(); }
    await rename(temporary, statePath);
  });
  stateWriteChain = write.catch(() => {});
  return write;
}

function makeStateCheckpointer(state) {
  let completed = 0;
  return async (force = false) => {
    completed += 1;
    if (!force && completed < 25) return;
    completed = 0;
    await saveState(state);
  };
}

async function cacheUsage() {
  const names = (await readdir(root, { withFileTypes: true }).catch(() => []))
    .filter(entry => entry.isFile() && /^[\da-f]{64}$/i.test(entry.name))
    .map(entry => entry.name);
  let bytes = 0;
  let files = 0;
  let next = 0;
  const workers = Array.from({ length: Math.min(32, names.length) }, async () => {
    while (next < names.length) {
      const name = names[next++];
      try {
        const info = await stat(path.join(root, name));
        if (info.isFile()) { bytes += info.size; files += 1; }
      } catch {}
    }
  });
  await Promise.all(workers);
  return { bytes, files, keys: new Set(names) };
}

async function activeCacheLimit() {
  try {
    const saved = JSON.parse(await readFile(deliveryStatePath, 'utf8'));
    const requested = Number(saved.limit);
    if (Number.isSafeInteger(requested) && requested > 0) return Math.min(requested, cacheBudgetCeiling);
  } catch {}
  return maxCacheBytes;
}

async function syncDeliveryIndex(state) {
  if (!cacheUsageSnapshot) return;
  let saved = {};
  try { saved = JSON.parse(await readFile(deliveryStatePath, 'utf8')); } catch {}
  const entries = Object.fromEntries(Object.entries(saved.entries ?? {})
    .filter(([key, entry]) => cacheUsageSnapshot.keys.has(key) && normalizeArtworkSource(entry.source)));
  for (const [key, asset] of Object.entries(state.assets ?? {})) {
    const source = normalizeArtworkSource(asset.originalUrl);
    if (!cacheUsageSnapshot.keys.has(key) || !source || !Number.isSafeInteger(asset.fileSize) || asset.fileSize <= 0) continue;
    const previous = entries[key];
    const fetched = Date.parse(asset.lastAccessedAt ?? asset.fetchedAt ?? '') || Date.now();
    const expiry = asset.expiry ? Date.parse(asset.expiry) : previous?.expires ?? Number.MAX_SAFE_INTEGER;
    entries[key] = {
      source,
      bytes: asset.fileSize,
      used: Number.isFinite(previous?.used) ? previous.used : fetched,
      hits: Number.isSafeInteger(previous?.hits) ? previous.hits : 0,
      expires: Number.isFinite(expiry) ? expiry : Number.MAX_SAFE_INTEGER,
      digest: asset.contentHash,
    };
  }
  const entriesBytes = Object.values(entries).reduce((sum, entry) => sum + (Number(entry.bytes) || 0), 0);
  const configured = Number(saved.limit);
  const limit = Number.isSafeInteger(configured) && configured > 0
    ? Math.min(configured, cacheBudgetCeiling) : maxCacheBytes;
  const temporary = `${deliveryStatePath}.${process.pid}.${randomUUID()}.tmp`;
  try {
    await writeFile(temporary, JSON.stringify({
      limit,
      paused: Boolean(saved.paused),
      reservedBytes: Math.max(0, cacheUsageSnapshot.bytes - entriesBytes),
      reservedFiles: Math.max(0, cacheUsageSnapshot.files - Object.keys(entries).length),
      entries,
    }), { flag: 'wx', mode: 0o640 });
    const file = await open(temporary, 'r+');
    try { await file.sync(); } finally { await file.close(); }
    await rename(temporary, deliveryStatePath);
    maxCacheBytes = limit;
  } finally { await unlink(temporary).catch(() => {}); }
}

function recordAsset(state, job, bytes, type, refresh = true) {
  const assetTypes = job.kinds ? [...job.kinds] : [];
  const fetchedAt = new Date().toISOString();
  const contentHash = createHash('sha256').update(bytes).digest('hex');
  const current = state.assets[job.key] ?? {
    assetId: job.key,
    provider: [...(job.providers ?? [])],
    providerAssetId: job.source,
    originalUrl: job.source,
    canonicalEntityIds: [...(job.canonicalEntityIds ?? [])],
    assetTypes,
    contentHash,
    contentType: type,
    fileSize: bytes.length,
    localPath: job.key,
    language: job.language ?? null,
    qualityMetadata: job.qualityMetadata ?? {},
    fetchedAt,
    lastVerifiedAt: fetchedAt,
    lastAccessedAt: null,
    expiry: job.expiry ?? null,
    licenseMetadata: job.licenseMetadata ?? [],
    attribution: (job.licenseMetadata ?? []).map(item => item.attribution).filter(Boolean).join('; '),
    downloadStatus: 'cached',
  };
  current.provider = [...new Set([...(current.provider ?? []), ...(job.providers ?? [])])];
  current.canonicalEntityIds = [...new Set([...(current.canonicalEntityIds ?? []), ...(job.canonicalEntityIds ?? [])])];
  current.assetTypes = [...new Set([...(current.assetTypes ?? []), ...assetTypes])];
  current.contentHash = contentHash;
  current.contentType = type;
  current.fileSize = bytes.length;
  current.lastVerifiedAt = fetchedAt;
  if (refresh) {
    current.fetchedAt = fetchedAt;
    current.expiry = job.expiry ?? current.expiry ?? null;
  }
  current.qualityMetadata = { ...(current.qualityMetadata ?? {}), ...(job.qualityMetadata ?? {}) };
  for (const item of job.licenseMetadata ?? []) {
    if (!current.licenseMetadata.some(existing => existing.provider === item.provider && existing.attribution === item.attribution)) {
      current.licenseMetadata.push(item);
    }
  }
  state.assets[job.key] = current;
}

const providerLicense = {
  tmdb: { license: 'non-commercial use with TMDB attribution', attribution: 'TMDB', expiryDays: 30 },
  omdb: { license: 'CC BY-NC 4.0', attribution: 'OMDb and contributors', expiryDays: null },
  tvmaze: { license: 'CC BY-SA', attribution: 'TVmaze', expiryDays: 30 },
  fanart: { license: 'fanart.tv contributor copyright retained', attribution: 'Fanart.tv', expiryDays: 7 },
};

function imageUrls(value, found = new Map(), provider = 'tmdb', personal = false, mediaId = null, featured = false, forced = false) {
  if (Array.isArray(value)) {
    for (const item of value) imageUrls(item, found, provider, personal, mediaId, featured, forced);
  } else if (value && typeof value === 'object') {
    for (const [key, item] of Object.entries(value)) {
      const kind = ({ posterUrl: 'poster', backdropUrl: 'backdrop', profileUrl: 'portrait', logoUrl: 'logo',
        representativeArtwork: 'story', imageUrl: provider === 'tvmaze' ? 'poster' : undefined,
        episodeImageUrl: provider === 'tvmaze' ? 'episode' : undefined })[key];
      if (kind && typeof item === 'string') {
        const source = normalizeArtworkSource(item);
        if (source && (provider !== 'tmdb' || process.env.REPRISE_TMDB_ARTWORK_CACHE_ALLOWED === 'true')) {
          const cacheKey = artworkCacheKey(source);
          const priority = forced && (kind === 'poster' || kind === 'backdrop') ? -10 : forced ? -3 : featured ? -3
            : (provider === 'omdb' || provider === 'fanart') && kind === 'poster' ? (personal ? -2 : -1)
            : kind === 'poster' || kind === 'portrait' ? (personal ? 0 : 1) : (personal ? 1 : 2);
          const job = found.get(cacheKey) ?? { key: cacheKey, source, kinds: new Set(), providers: new Set(),
            canonicalEntityIds: new Set(), licenseMetadata: [], qualityMetadata: {}, priority, attempts: 0, nextAttemptAt: 0 };
          job.kinds.add(kind);
          job.providers.add(provider);
          if (mediaId) job.canonicalEntityIds.add(mediaId);
          const policy = providerLicense[provider];
          const attribution = typeof value.copyright === 'string' ? value.copyright : policy?.attribution ?? provider;
          if (!job.licenseMetadata.some(item => item.provider === provider && item.attribution === attribution)) {
            job.licenseMetadata.push({ provider, license: policy?.license ?? 'terms_unverified', attribution,
              copyrightLink: value.copyrightLink ?? null });
          }
          if (typeof value.language === 'string') job.language = value.language;
          if (value.width || value.height || value.likes) job.qualityMetadata = {
            ...job.qualityMetadata, width: value.width ?? null, height: value.height ?? null, likes: value.likes ?? null,
          };
          if (policy?.expiryDays) job.expiry = new Date(Date.now() + policy.expiryDays * 86400000).toISOString();
          job.priority = Math.min(job.priority, priority);
          found.set(cacheKey, job);
        }
      }
      imageUrls(item, found, provider, personal, mediaId, featured, forced);
    }
  }
  return found;
}

async function discoverFromDatabase(client, state, options) {
  const forcedIds = new Set(options.priorityMediaIds);
  const featuredIds = forcedIds;
  const rows = await client.query(`
    SELECT media_id, provider, payload FROM media_provider_metadata
    WHERE media_id = ANY($1::uuid[]) AND provider IN ('tmdb','omdb','tvmaze','fanart')
  `, [options.priorityMediaIds.slice(0,12)]);
  const found = new Map();
  for (const row of rows.rows) {
    const forced = forcedIds.has(row.media_id);
    const featured = featuredIds.has(row.media_id) || forced;
    imageUrls(row.payload, found, row.provider, row.personal || featured, row.media_id, featured, forced);
  }
  if (options.sourceUrl) {
    const source = normalizeArtworkSource(options.sourceUrl);
    const key = artworkCacheKey(source);
    found.set(key, found.get(key) ?? { key, source, kinds: new Set(['fixture']), priority: 0, attempts: 0, nextAttemptAt: 0 });
  }

  if (process.env.OMDB_API_KEY && !options.fixtureDir) {
    const candidates = await client.query(`
      SELECT media.id, media.title, identifier.external_id AS imdb_id,
        COALESCE(omdb.payload->>'posterUrl', '') AS poster_url,
        COALESCE(omdb.payload->>'posterCheckedAt', '') AS poster_checked_at,
        EXISTS (SELECT 1 FROM interaction_state state WHERE state.media_id = media.id) AS personal
      FROM media_identifiers identifier
      JOIN media ON media.id = identifier.media_id
      LEFT JOIN media_provider_metadata omdb ON omdb.media_id = media.id AND omdb.provider = 'omdb'
      WHERE media.id = ANY($1::uuid[]) AND identifier.provider = 'imdb' AND identifier.external_id ~ '^tt[0-9]{7,10}$'
      ORDER BY personal DESC, media.title, media.id
    `, [options.priorityMediaIds.slice(0,12)]);
    const grouped = new Map();
    for (const row of candidates.rows) {
      const candidate = grouped.get(row.imdb_id) ?? { imdbId: row.imdb_id, title: row.title, mediaIds: [], posterUrl: null, checked: false, personal: false };
      candidate.mediaIds.push(row.id);
      candidate.posterUrl ||= omdbPosterUrl(row.poster_url);
      candidate.checked ||= Boolean(row.poster_checked_at);
      candidate.personal ||= row.personal;
      grouped.set(row.imdb_id, candidate);
    }
    const pending = [...grouped.values()].filter(item => !item.posterUrl && !item.checked
      && !state.omdb.checked[item.imdbId]
      && (!state.omdb.failures[item.imdbId] || state.omdb.failures[item.imdbId].nextAttemptAt <= Date.now()))
      .sort((a, b) => Number(b.personal) - Number(a.personal) || a.title.localeCompare(b.title));
    await enrichPosters(client, pending.slice(0, options.limit), state, found);
  }
  return found;
}

function retryDelay(response, attempt) {
  const header = response?.headers?.get('retry-after');
  const seconds = Number(header);
  const requested = Number.isFinite(seconds) ? seconds * 1000 : header ? Date.parse(header) - Date.now() : 0;
  return Math.min(5000, Math.max(250 * 2 ** attempt, Number.isFinite(requested) && requested > 0 ? requested : 0));
}

function updateProviderHealth(state, provider, capability, status, error = null) {
  state.providers ??= {};
  const providerState = state.providers[provider] ?? {};
  const capabilityState = providerState[capability] ?? { successCount: 0, failureCount: 0 };
  const previousStatus = capabilityState.status;
  capabilityState.status = status;
  capabilityState.lastAttemptAt = new Date().toISOString();
  if (status === 'healthy') {
    capabilityState.successCount += 1;
    capabilityState.lastSuccessAt = capabilityState.lastAttemptAt;
    capabilityState.lastError = null;
    capabilityState.consecutiveFailureCount = 0;
    capabilityState.circuitOpenUntil = null;
    capabilityState.nextHealthCheckAt = Date.now() + 5 * 60 * 1000;
  } else {
    capabilityState.failureCount += 1;
    capabilityState.consecutiveFailureCount = (capabilityState.consecutiveFailureCount || 0) + 1;
    capabilityState.lastError = error;
    if (!['rate_limited', 'authentication_required', 'permission_required'].includes(status)
      && capabilityState.consecutiveFailureCount >= 3) {
      capabilityState.status = 'unavailable';
      capabilityState.circuitOpenUntil = Date.now() + 60 * 1000;
    }
    capabilityState.nextHealthCheckAt = Date.now() + (capabilityState.circuitOpenUntil ? 60 * 1000 : 5 * 60 * 1000);
  }
  capabilityState.lastHealthCheckAt = capabilityState.lastAttemptAt;
  if (providerRecovered(previousStatus, capabilityState.status)) capabilityState.recoveredAt = capabilityState.lastAttemptAt;
  providerState[capability] = capabilityState;
  state.providers[provider] = providerState;
  return providerRecovered(previousStatus, capabilityState.status);
}

async function recheckFailedArtworkProviders(client, state) {
  const byProvider = new Map();
  for (const [key, job] of Object.entries(state.jobs ?? {})) {
    if (job.status !== 'failed') continue;
    const provider = providerForSource(job.source);
    if (!byProvider.has(provider)) byProvider.set(provider, []);
    byProvider.get(provider).push([key, job]);
  }
  const queuedFailures = await client.query(`
    SELECT DISTINCT ON (provider) asset_key, source_url AS source, provider, status,
      last_error AS "lastError", next_attempt_at AS "nextAttemptAt"
    FROM artwork_jobs WHERE status IN ('temporarily_failed', 'provider_unavailable', 'authentication_required', 'corrupted')
    ORDER BY provider, priority, requested_at
  `);
  for (const job of queuedFailures.rows) {
    const provider = providerForSource(job.source);
    if (!byProvider.has(provider)) byProvider.set(provider, []);
    byProvider.get(provider).push([job.asset_key, job]);
  }
  for (const [provider, stateForProvider] of Object.entries(state.providers ?? {})) {
    const health = stateForProvider.artwork;
    if (health?.status && health.status !== 'healthy' && (health.nextHealthCheckAt || 0) <= Date.now()
      && !byProvider.has(provider)) byProvider.set(provider, []);
  }
  for (const [provider, failures] of byProvider) {
    if (provider === 'unknown') continue;
    const health = state.providers?.[provider]?.artwork;
    if ((health?.nextHealthCheckAt || 0) > Date.now()) continue;
    const reference = Object.values(state.assets ?? {}).find(asset =>
      (asset.provider ?? []).includes(provider) && typeof asset.originalUrl === 'string')?.originalUrl ?? failures[0]?.[1].source;
    if (!reference) {
      if (health) health.nextHealthCheckAt = Date.now() + 5 * 60 * 1000;
      continue;
    }
    const allowedHost = ({ tmdb: 'image.tmdb.org', omdb: 'm.media-amazon.com',
      fanart: 'assets.fanart.tv', tvmaze: 'static.tvmaze.com' })[provider];
    if (!allowedHost || new URL(reference).hostname !== allowedHost) continue;
    try {
      const response = await safeFetch(reference, {
        method: 'HEAD', headers: { Accept: 'image/*' }, signal: AbortSignal.timeout(6000),
      }, [allowedHost]);
      const contentType = response.headers.get('content-type')?.split(';', 1)[0].toLowerCase();
      const status = response.ok && contentType?.startsWith('image/') ? 'healthy'
        : response.status === 401 ? 'authentication_required'
          : response.status === 403 ? 'permission_required'
            : response.status === 404 ? 'degraded' : 'unavailable';
      const recovered = updateProviderHealth(state, provider, 'artwork', status,
        status === 'healthy' ? null : 'health_http_' + response.status);
      if (recovered) {
        for (const [, job] of failures) {
          const failureStatus = classifyArtworkFailure({ errorCode: job.lastError, providerHealthy: true });
          if (shouldRequeueArtworkJob(failureStatus, job.nextAttemptAt || 0, 'healthy', Date.now())) {
            job.status = 'pending';
            job.nextAttemptAt = 0;
            job.lastError = null;
          }
        }
        await client?.query(`
          UPDATE artwork_jobs SET status = 'pending', next_attempt_at = now(), last_error = NULL, updated_at = now()
            , attempt_count = 0
          WHERE provider = $1 AND status IN ('temporarily_failed', 'provider_unavailable', 'corrupted', 'authentication_required')
        `, [provider]);
      }
    } catch (error) {
      updateProviderHealth(state, provider, 'artwork', 'unavailable', error.cause?.code || error.name || 'network_failure');
    }
  }
}

function providerForSource(source) {
  const host = new URL(source).hostname;
  if (host === 'image.tmdb.org') return 'tmdb';
  if (host === 'm.media-amazon.com') return 'omdb';
  if (host === 'assets.fanart.tv') return 'fanart';
  if (host === 'static.tvmaze.com') return 'tvmaze';
  return 'unknown';
}

let lastTvmazeRequestAt = 0;
async function pacedTvmaze(call) {
  const wait = Math.max(0, 650 - (Date.now() - lastTvmazeRequestAt));
  if (wait) await new Promise(resolve => setTimeout(resolve, wait));
  lastTvmazeRequestAt = Date.now();
  return call();
}

let lastTraktRequestAt = 0;
async function pacedTrakt(call) {
  const wait = Math.max(0, 1000 - (Date.now() - lastTraktRequestAt));
  if (wait) await new Promise(resolve => setTimeout(resolve, wait));
  lastTraktRequestAt = Date.now();
  return call();
}

let lastWatchmodeRequestAt = 0;
async function pacedWatchmode(call) {
  const wait = Math.max(0, 1000 - (Date.now() - lastWatchmodeRequestAt));
  if (wait) await new Promise(resolve => setTimeout(resolve, wait));
  lastWatchmodeRequestAt = Date.now();
  return call();
}

function cleanSummary(value) {
  return typeof value === 'string' ? value.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 1800) : null;
}

async function saveProviderRecord(client, mediaId, provider, status, payload, retryAfterAt, lastError = null) {
  if (!providerCanPersistMetadata(provider)) throw new Error('provider_policy_blocks_persistence');
  await client.query(`
    INSERT INTO media_provider_metadata
      (media_id, provider, status, payload, attempt_count, last_attempt_at, retry_after, fetched_at, last_error)
    VALUES ($1, $2, $3, $4::jsonb, 1, now(), $5, $6, $7)
    ON CONFLICT (media_id, provider) DO UPDATE SET
      status = CASE
        WHEN media_provider_metadata.status = 'complete' AND EXCLUDED.status = 'partial' THEN 'complete'
        ELSE EXCLUDED.status
      END,
      payload = media_provider_metadata.payload || jsonb_strip_nulls(EXCLUDED.payload),
      attempt_count = media_provider_metadata.attempt_count + 1,
      last_attempt_at = now(),
      retry_after = EXCLUDED.retry_after,
      fetched_at = CASE WHEN EXCLUDED.status = 'complete'
        THEN COALESCE(EXCLUDED.fetched_at, media_provider_metadata.fetched_at)
        ELSE media_provider_metadata.fetched_at END,
      last_error = EXCLUDED.last_error
  `, [mediaId, provider, status, JSON.stringify(payload), new Date(retryAfterAt),
    status === 'complete' || status === 'partial' ? new Date() : null, lastError]);
}

async function saveProviderFailure(client, mediaId, provider, status, retryAfterAt, lastError) {
  if (!providerCanPersistMetadata(provider)) throw new Error('provider_policy_blocks_persistence');
  await client.query(`
    INSERT INTO media_provider_metadata
      (media_id, provider, status, payload, attempt_count, last_attempt_at, retry_after, fetched_at, last_error)
    VALUES ($1, $2, $3, '{}'::jsonb, 1, now(), $4, NULL, $5)
    ON CONFLICT (media_id, provider) DO UPDATE SET
      status = CASE WHEN media_provider_metadata.status IN ('complete', 'partial')
        THEN media_provider_metadata.status ELSE EXCLUDED.status END,
      attempt_count = media_provider_metadata.attempt_count + 1,
      last_attempt_at = now(),
      retry_after = EXCLUDED.retry_after,
      last_error = EXCLUDED.last_error
  `, [mediaId, provider, status, new Date(retryAfterAt), String(lastError ?? 'provider_failure').slice(0, 100)]);
}

async function enrichTvmaze(client, state, limit) {
  const rows = await client.query(`
    SELECT media.id, media.title, identifier.external_id AS imdb_id,
      EXISTS (SELECT 1 FROM interaction_state current WHERE current.media_id = media.id) AS personal
    FROM media_identifiers identifier
    JOIN media ON media.id = identifier.media_id
    LEFT JOIN media_provider_metadata cached ON cached.media_id = media.id AND cached.provider = 'tvmaze'
    WHERE media.kind = 'series' AND identifier.provider = 'imdb'
      AND identifier.external_id ~ '^tt[0-9]{7,10}$'
      AND (cached.media_id IS NULL OR cached.retry_after IS NULL OR cached.retry_after <= now())
    ORDER BY personal DESC, media.title, media.id
    LIMIT $1
  `, [Math.min(20, limit)]);
  let success = 0;
  let failure = 0;
  for (const row of rows.rows) {
    const show = await pacedTvmaze(() => lookupTvmazeShowByImdb(row.imdb_id));
    if (show.status === 'not_found') {
      await saveProviderFailure(client, row.id, 'tvmaze', 'not_found', Date.now() + 7 * 86400000, 'show_not_found');
      continue;
    }
    if (show.status === 'rate_limited') {
      await saveProviderFailure(client, row.id, 'tvmaze', 'error', Date.now() + show.retryAfterMs, 'rate_limited');
      updateProviderHealth(state, 'tvmaze', 'metadata', 'rate_limited', 'rate_limited');
      failure += 1;
      continue;
    }
    if (show.status !== 'success') {
      await saveProviderFailure(client, row.id, 'tvmaze', 'error', Date.now() + 60 * 60000,
        show.status === 'temporary_failure' ? show.code : show.status);
      updateProviderHealth(state, 'tvmaze', 'metadata', 'unavailable', show.status);
      failure += 1;
      continue;
    }
    const episodeResult = await pacedTvmaze(() => getTvmazeEpisodes(show.value.id));
    if (episodeResult.status !== 'success') {
      const partial = { tvmazeId: show.value.id, name: show.value.name,
        imageUrl: show.value.image?.original ?? show.value.image?.medium ?? null };
      const retryAt = episodeResult.status === 'rate_limited' ? Date.now() + episodeResult.retryAfterMs : Date.now() + 60 * 60000;
      await saveProviderRecord(client, row.id, 'tvmaze', 'partial', partial, retryAt,
        episodeResult.status === 'temporary_failure' ? episodeResult.code : episodeResult.status);
      updateProviderHealth(state, 'tvmaze', 'metadata', 'degraded', episodeResult.status);
      failure += 1;
      continue;
    }
    const episodes = episodeResult.value.map(episode => ({
      id: episode.id, name: episode.name, season: episode.season, number: episode.number,
      airdate: episode.airdate, airtime: episode.airtime, runtime: episode.runtime,
      summary: cleanSummary(episode.summary), episodeImageUrl: episode.image?.medium ?? episode.image?.original ?? null,
    }));
    const today = new Date().toISOString().slice(0, 10);
    const upcoming = episodes.filter(episode => episode.airdate && episode.airdate >= today)
      .sort((a, b) => a.airdate.localeCompare(b.airdate) || (a.airtime ?? '').localeCompare(b.airtime ?? ''));
    const payload = {
      tvmazeId: show.value.id, name: show.value.name, status: show.value.status,
      premiered: show.value.premiered, ended: show.value.ended, summary: cleanSummary(show.value.summary),
      genres: show.value.genres ?? [], schedule: show.value.schedule,
      network: show.value.network?.name ?? null, webChannel: show.value.webChannel?.name ?? null,
      imageUrl: show.value.image?.original ?? show.value.image?.medium ?? null,
      episodes, nextEpisode: upcoming[0] ?? null, attribution: 'TVmaze (CC BY-SA)',
      fetchedAt: new Date().toISOString(),
    };
    await saveProviderRecord(client, row.id, 'tvmaze', 'complete', payload, Date.now() + 60 * 60000);
    updateProviderHealth(state, 'tvmaze', 'metadata', 'healthy');
    success += 1;
    await saveState(state);
  }
  return { success, failure, candidates: rows.rows.length };
}

function fanartOptions(items, key) {
  return (Array.isArray(items) ? items : []).flatMap(item => {
    if (typeof item.url !== 'string' || typeof item.copyright !== 'string' || !item.copyright.trim()) return [];
    const preview = item.url.replace('/fanart/', '/preview/');
    const largePreview = item.url.replace('/fanart/', '/bigpreview/');
    if (!normalizeArtworkSource(preview)) return [];
    return [{
      [key]: preview,
      largePreviewUrl: normalizeArtworkSource(largePreview) ? largePreview : preview,
      originalUrl: item.url,
      language: item.lang ?? null,
      likes: Number(item.likes) || 0,
      copyright: item.copyright,
      copyrightLink: item.copyright_link ?? null,
      added: item.added ?? null,
      width: Number(item.width) || null,
      height: Number(item.height) || null,
    }];
  }).sort((a, b) => Number(b.language === 'en') - Number(a.language === 'en') || b.likes - a.likes);
}

async function enrichFanart(client, state, limit) {
  if (!process.env.FANART_TV_API_KEY) return { success: 0, failure: 0, candidates: 0, enabled: false };
  const rows = await client.query(`
    SELECT media.id, media.kind, identifier.external_id AS tmdb_id,
      EXISTS (SELECT 1 FROM interaction_state current WHERE current.media_id = media.id) AS personal
    FROM media_identifiers identifier
    JOIN media ON media.id = identifier.media_id
    LEFT JOIN media_provider_metadata cached ON cached.media_id = media.id AND cached.provider = 'fanart'
    WHERE identifier.provider = 'tmdb' AND media.kind IN ('movie', 'series')
      AND (cached.media_id IS NULL OR cached.retry_after IS NULL OR cached.retry_after <= now())
    ORDER BY personal DESC, media.title, media.id
    LIMIT $1
  `, [Math.min(10, limit)]);
  let success = 0;
  let failure = 0;
  for (const row of rows.rows) {
    await pacedTvmaze(async () => {
      const url = new URL('https://webservice.fanart.tv/v3.2/' + (row.kind === 'movie' ? 'movies/' : 'tv/') + encodeURIComponent(row.tmdb_id));
      if (row.kind === 'series') url.searchParams.set('source', 'tmdb');
      const response = await safeFetch(url, { headers: {
        'api-key': process.env.FANART_TV_API_KEY,
        ...(process.env.FANART_TV_PERSONAL_API_KEY ? { 'client-key': process.env.FANART_TV_PERSONAL_API_KEY } : {}),
        Accept: 'application/json',
      },
        signal: AbortSignal.timeout(8000) }, ['webservice.fanart.tv']);
      if (response.status === 404) return { status: 'not_found' };
      if (response.status === 429) return { status: 'rate_limited', retryAfterMs: retryDelay(response, 0) };
      if (!response.ok) return { status: 'temporary_failure', code: 'http_' + response.status };
      try { return { status: 'success', value: await response.json() }; }
      catch { return { status: 'invalid_response' }; }
    }).then(async result => {
      if (result.status === 'not_found') {
        await saveProviderFailure(client, row.id, 'fanart', 'not_found', Date.now() + 7 * 86400000, 'artwork_not_found');
        return;
      }
      if (result.status !== 'success') {
        const retryAt = result.status === 'rate_limited' ? Date.now() + result.retryAfterMs : Date.now() + 60 * 60000;
        const error = result.status === 'temporary_failure' ? result.code : result.status;
        await saveProviderFailure(client, row.id, 'fanart', 'error', retryAt, error);
        updateProviderHealth(state, 'fanart', 'metadata', result.status === 'rate_limited' ? 'rate_limited' : 'degraded', error);
        failure += 1;
        return;
      }
      const data = result.value;
      const posterOptions = fanartOptions(row.kind === 'movie' ? data.movieposter : data.tvposter, 'posterUrl');
      const backdropOptions = fanartOptions(row.kind === 'movie' ? data.moviebackground : data.showbackground, 'backdropUrl');
      const logoOptions = fanartOptions(row.kind === 'movie' ? (data.hdmovielogo ?? data.movielogo) : (data.hdtvlogo ?? data.clearlogo ?? data.tvlogo), 'logoUrl');
      const bannerOptions = fanartOptions(row.kind === 'movie' ? data.moviebanner : data.tvbanner, 'bannerUrl');
      const payload = {
        provider: 'fanart',
        mediaType: row.kind,
        tmdbId: row.tmdb_id,
        posterUrl: posterOptions[0]?.posterUrl ?? null,
        backdropUrl: backdropOptions[0]?.backdropUrl ?? null,
        logoUrl: logoOptions[0]?.logoUrl ?? null,
        bannerUrl: bannerOptions[0]?.bannerUrl ?? null,
        posterOptions,
        backdropOptions,
        logoOptions,
        bannerOptions,
        licenseStatus: 'fanart contributor copyright retained',
        fetchedAt: new Date().toISOString(),
      };
      const hasArt = posterOptions.length + backdropOptions.length + logoOptions.length + bannerOptions.length > 0;
      await saveProviderRecord(client, row.id, 'fanart', hasArt ? 'complete' : 'partial', payload, Date.now() + 7 * 86400000,
        hasArt ? null : 'no_copyright_attributed_artwork');
      updateProviderHealth(state, 'fanart', 'metadata', 'healthy');
      success += 1;
    }).catch(async error => {
      await saveProviderFailure(client, row.id, 'fanart', 'error', Date.now() + 60 * 60000, error.cause?.code || error.name);
      updateProviderHealth(state, 'fanart', 'metadata', 'unavailable', error.cause?.code || error.name);
      failure += 1;
    });
    await saveState(state);
  }
  return { success, failure, candidates: rows.rows.length, enabled: true };
}

async function enrichTrakt(client, state, limit) {
  const clientId = process.env.TRAKT_CLIENT_ID;
  if (!clientId) return { success: 0, failure: 0, candidates: 0, enabled: false };
  const rows = await client.query(`
    SELECT media.id, media.kind, identifier.external_id AS tmdb_id,
      (SELECT max(CASE WHEN current.favorite THEN 5 WHEN current.liked THEN 4
          WHEN current.would_recommend THEN 3 ELSE current.rating END)
       FROM interaction_state current WHERE current.media_id = media.id
         AND NOT current.hidden AND NOT current.not_interested) AS taste_strength
    FROM media_identifiers identifier
    JOIN media ON media.id = identifier.media_id AND media.kind = identifier.kind
    LEFT JOIN media_provider_metadata cached ON cached.media_id = media.id AND cached.provider = 'trakt'
    WHERE identifier.provider = 'tmdb' AND media.kind IN ('movie', 'series')
      AND identifier.external_id ~ '^[0-9]{1,12}$'
      AND EXISTS (SELECT 1 FROM interaction_state current WHERE current.media_id = media.id
        AND NOT current.hidden AND NOT current.not_interested
        AND (current.favorite OR current.liked OR current.would_recommend OR current.rating >= 8))
      AND (cached.media_id IS NULL OR cached.retry_after IS NULL OR cached.retry_after <= now())
    ORDER BY taste_strength DESC NULLS LAST, media.title, media.id
    LIMIT $1
  `, [Math.min(8, limit)]);
  let success = 0;
  let failure = 0;
  for (const row of rows.rows) {
    const result = await pacedTrakt(() => traktAdapter.operations.relatedTitles({
      kind: row.kind, tmdbId: row.tmdb_id, clientId, fetcher: safeFetch,
    }));
    if (result.status === 'not_found') {
      await saveProviderFailure(client, row.id, 'trakt', 'not_found', Date.now() + 7 * 86400000, 'related_titles_not_found');
      continue;
    }
    if (result.status !== 'success') {
      const retryAt = result.status === 'rate_limited' ? Date.now() + result.retryAfterMs
        : result.status === 'authentication_failed' || result.status === 'authentication_required'
          ? Date.now() + 24 * 60 * 60 * 1000 : Date.now() + 60 * 60 * 1000;
      const error = result.status === 'temporary_failure' ? result.code : result.status;
      await saveProviderFailure(client, row.id, 'trakt', 'error', retryAt, error);
      updateProviderHealth(state, 'trakt', 'recommendations', result.status === 'rate_limited'
        ? 'rate_limited' : result.status === 'authentication_failed' || result.status === 'authentication_required'
          ? 'authentication_required' : 'degraded', error);
      failure += 1;
      continue;
    }
    const payload = {
      source: 'trakt-related',
      seedTmdbId: Number(row.tmdb_id),
      related: result.value,
      attribution: 'Trakt related titles',
      fetchedAt: new Date().toISOString(),
    };
    await saveProviderRecord(client, row.id, 'trakt', 'complete', payload, Date.now() + 7 * 86400000);
    updateProviderHealth(state, 'trakt', 'recommendations', 'healthy');
    success += 1;
    await saveState(state);
  }
  return { success, failure, candidates: rows.rows.length, enabled: true };
}

async function enrichWatchmode(client, state, limit) {
  const apiKey = process.env.WATCHMODE_API_KEY?.trim();
  if (!apiKey) return { success: 0, failure: 0, candidates: 0, enabled: false, creditsUsed: 0, creditLimit: 2500 };
  if (!providerCanPersistMetadata('watchmode')) {
    updateProviderHealth(state, 'watchmode', 'metadata', 'permission_required', 'provider_policy_blocks_persistence');
    return { success: 0, failure: 0, candidates: 0, enabled: false, policyBlocked: true, creditsUsed: 0, creditLimit: 2500 };
  }

  const period = new Date().toISOString().slice(0, 7);
  if (state.watchmode?.period !== period) {
    state.watchmode = { period, creditsUsed: 0, quota: null, quotaUsed: null };
  }
  const configuredLimitValue = Number(process.env.REPRISE_WATCHMODE_MONTHLY_CREDIT_LIMIT);
  const configuredLimit = Number.isFinite(configuredLimitValue)
    ? Math.min(2500, Math.max(0, configuredLimitValue)) : 2500;
  const providerQuota = Number(state.watchmode.quota);
  const creditLimit = state.watchmode.quota === null || state.watchmode.quota === undefined || !Number.isFinite(providerQuota)
    ? configuredLimit : Math.min(configuredLimit, Math.max(0, providerQuota));
  const creditsUsed = Math.max(Number(state.watchmode.creditsUsed) || 0, Number(state.watchmode.quotaUsed) || 0);
  state.watchmode.creditsUsed = creditsUsed;
  if (creditsUsed + 2 > creditLimit) {
    return { success: 0, failure: 0, candidates: 0, enabled: true, quotaReached: true, creditsUsed, creditLimit };
  }

  const rows = await client.query(`
    SELECT media.id, identifier.external_id AS imdb_id,
      EXISTS (SELECT 1 FROM interaction_state current WHERE current.media_id = media.id
        AND (current.rating IS NOT NULL OR current.favorite OR current.liked OR current.watchlisted
          OR current.would_recommend OR current.wants_to_rewatch)) AS personal,
      COALESCE((SELECT max(CASE WHEN current.favorite THEN 5 WHEN current.liked THEN 4
          WHEN current.would_recommend THEN 3 ELSE current.rating END)
       FROM interaction_state current WHERE current.media_id = media.id
         AND NOT current.hidden AND NOT current.not_interested), 0) AS taste_strength
    FROM media_identifiers identifier
    JOIN media ON media.id = identifier.media_id AND media.kind = identifier.kind
    LEFT JOIN media_provider_metadata cached ON cached.media_id = media.id AND cached.provider = 'watchmode'
    WHERE identifier.provider = 'imdb' AND identifier.external_id ~ '^tt[0-9]{7,10}$'
      AND media.kind IN ('movie', 'series')
      AND (EXISTS (SELECT 1 FROM interaction_state current WHERE current.media_id = media.id
          AND (current.rating IS NOT NULL OR current.favorite OR current.liked OR current.watchlisted
            OR current.would_recommend OR current.wants_to_rewatch))
        OR cached.status = 'pending')
      AND (cached.media_id IS NULL OR cached.retry_after IS NULL OR cached.retry_after <= now()
        OR cached.status = 'pending')
    ORDER BY COALESCE(cached.status = 'pending', false) DESC, personal DESC, taste_strength DESC, media.title, media.id
    LIMIT $1
  `, [Math.min(20, limit, Math.floor((creditLimit - creditsUsed) / 2))]);

  let success = 0;
  let failure = 0;
  for (const row of rows.rows) {
    if (state.watchmode.creditsUsed + 2 > creditLimit) break;
    state.watchmode.creditsUsed += 2;
    await saveState(state);
    const result = await pacedWatchmode(() => watchmodeAdapter.operations.streamingAvailability({
      imdbId: row.imdb_id, apiKey, fetcher: safeFetch,
    }));
    if (result.status === 'success') {
      const payload = {
        provider: 'watchmode',
        imdbId: row.imdb_id,
        sourceType: 'streaming_availability',
        sources: result.value.sources,
        regions: [...new Set(result.value.sources.map(source => source.region))],
        attribution: 'Availability data from Watchmode',
        checkedAt: result.value.checkedAt,
        cacheUntil: result.value.cacheUntil,
        creditCost: result.value.creditCost,
      };
      await saveProviderRecord(client, row.id, 'watchmode', 'complete', payload,
        Date.parse(result.value.cacheUntil), result.value.sources.length ? null : 'no_sources_for_enabled_regions');
      state.watchmode.quota = result.value.quota ?? state.watchmode.quota;
      state.watchmode.quotaUsed = result.value.quotaUsed ?? state.watchmode.quotaUsed;
      state.watchmode.creditsUsed = Math.max(state.watchmode.creditsUsed, Number(result.value.quotaUsed) || 0);
      updateProviderHealth(state, 'watchmode', 'metadata', 'healthy');
      success += 1;
      continue;
    }

    const retryAt = result.status === 'rate_limited' ? Date.now() + (result.retryAfterMs ?? 60 * 60 * 1000)
      : result.status === 'authentication_required' || result.status === 'authentication_failed'
        ? Date.now() + 24 * 60 * 60 * 1000 : result.status === 'not_found'
          ? Date.now() + 7 * 86400000 : Date.now() + 60 * 60 * 1000;
    if (result.status === 'not_found') {
      await saveProviderFailure(client, row.id, 'watchmode', 'not_found', retryAt, result.code ?? result.status);
    } else {
      await saveProviderFailure(client, row.id, 'watchmode', 'error', retryAt, result.code ?? result.status);
    }
    updateProviderHealth(state, 'watchmode', 'metadata', result.status === 'rate_limited' ? 'rate_limited'
      : result.status === 'authentication_required' || result.status === 'authentication_failed' ? 'authentication_required'
        : result.status === 'permission_required' ? 'permission_required' : 'degraded', result.code ?? result.status);
    failure += 1;
  }
  await saveState(state);
  return { success, failure, candidates: rows.rows.length, enabled: true,
    creditsUsed: state.watchmode.creditsUsed, creditLimit };
}

async function fetchOmdbPoster(imdbId, state) {
  const url = new URL('https://www.omdbapi.com/');
  url.searchParams.set('apikey', process.env.OMDB_API_KEY);
  url.searchParams.set('i', imdbId);
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const day = new Date().toISOString().slice(0, 10);
    if (state.omdb.day !== day) state.omdb = { day, requests: 0, checked: {}, failures: {} };
    if (state.omdb.requests >= omdbDailyLimit) return { quota: true };
    state.omdb.requests += 1;
    await saveState(state);
    try {
      const response = await safeFetch(url, { signal: AbortSignal.timeout(8000) }, ['www.omdbapi.com']);
      if (response.status === 429) {
        updateProviderHealth(state, 'omdb', 'metadata', 'rate_limited', 'http_429');
        if (attempt < 2) { await new Promise(resolve => setTimeout(resolve, retryDelay(response, attempt))); continue; }
        return { error: 'http_429', retryAfter: Date.now() + 60 * 60 * 1000 };
      }
      if (!response.ok) {
        updateProviderHealth(state, 'omdb', 'metadata', 'unavailable', 'http_' + response.status);
        return { error: 'http_' + response.status, retryAfter: Date.now() + 60 * 60 * 1000 };
      }
      const data = await response.json();
      if (data.Response !== 'True' && /limit/i.test(data.Error || '')) {
        updateProviderHealth(state, 'omdb', 'metadata', 'rate_limited', 'daily_limit');
        return { quota: true };
      }
      updateProviderHealth(state, 'omdb', 'metadata', 'healthy');
      return { posterUrl: data.Response === 'True' ? omdbPosterUrl(data.Poster) : null };
    } catch (error) {
      if (attempt === 2) {
        updateProviderHealth(state, 'omdb', 'metadata', 'unavailable', error.cause?.code || error.name);
        return { error: error.cause?.code || error.name, retryAfter: Date.now() + 60 * 60 * 1000 };
      }
      await new Promise(resolve => setTimeout(resolve, 250 * 2 ** attempt));
    }
  }
  return { error: 'request_failed', retryAfter: Date.now() + 60 * 60 * 1000 };
}

async function enrichPosters(client, candidates, state, found) {
  let next = 0;
  let quotaReached = false;
  const workers = Array.from({ length: Math.min(omdbConcurrency, candidates.length) }, async () => {
    while (next < candidates.length && !quotaReached) {
      const candidate = candidates[next++];
      const result = await fetchOmdbPoster(candidate.imdbId, state);
      if (result.quota) { quotaReached = true; break; }
      if (result.error) {
        state.omdb.failures[candidate.imdbId] = { error: result.error, nextAttemptAt: result.retryAfter };
        await saveState(state);
        continue;
      }
      state.omdb.checked[candidate.imdbId] = Date.now();
      delete state.omdb.failures[candidate.imdbId];
      if (result.posterUrl) {
        for (const mediaId of candidate.mediaIds) {
          await client.query(`
            INSERT INTO media_provider_metadata (media_id, provider, status, payload, attempt_count, last_attempt_at, fetched_at)
            VALUES ($1, 'omdb', 'complete', jsonb_build_object('posterUrl', $2::text, 'posterCheckedAt', now()), 1, now(), now())
            ON CONFLICT (media_id, provider) DO UPDATE SET
              payload = media_provider_metadata.payload || jsonb_build_object('posterUrl', $2::text, 'posterCheckedAt', now()),
              last_attempt_at = now(), last_error = NULL
          `, [mediaId, result.posterUrl]);
        }
        const source = normalizeArtworkSource(result.posterUrl);
        if (source) {
          const key = artworkCacheKey(source);
          const job = found.get(key) ?? { key, source, kinds: new Set(), priority: candidate.personal ? -2 : -1, attempts: 0, nextAttemptAt: 0 };
          job.kinds.add('poster');
          job.priority = Math.min(job.priority, candidate.personal ? -2 : -1);
          found.set(key, job);
        }
      } else {
        for (const mediaId of candidate.mediaIds) {
          await client.query(`
            INSERT INTO media_provider_metadata (media_id, provider, status, payload, attempt_count, last_attempt_at, fetched_at)
            VALUES ($1, 'omdb', 'complete', jsonb_build_object('posterUrl', NULL, 'posterCheckedAt', now()), 1, now(), now())
            ON CONFLICT (media_id, provider) DO UPDATE SET
              payload = media_provider_metadata.payload || jsonb_build_object('posterUrl', NULL, 'posterCheckedAt', now()),
              last_attempt_at = now()
          `, [mediaId]);
        }
      }
      await saveState(state);
    }
  });
  await Promise.all(workers);
}

async function readBounded(response, maxBytes) {
  const reader = response.body?.getReader();
  if (!reader) throw new Error('empty_response');
  const chunks = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maxBytes) { await reader.cancel(); throw new Error('image_too_large'); }
    chunks.push(Buffer.from(value));
  }
  return Buffer.concat(chunks, size);
}

async function fixtureBytes(directory, key) {
  for (const name of [key, `${key}.jpg`, `${key}.jpeg`, `${key}.png`, `${key}.webp`]) {
    try { return await readFile(path.join(directory, name)); } catch (error) { if (error.code !== 'ENOENT') throw error; }
  }
  throw new Error('fixture_missing');
}

let commitChain = Promise.resolve();
async function storeImage(key, bytes, type, forceReplace = false) {
  let release;
  const previous = commitChain;
  commitChain = new Promise(resolve => { release = resolve; });
  await previous;
  try {
    const target = path.join(root, key);
    let replacedBytes = 0;
    let replacedFiles = 0;
    try {
      const current = await readFile(target);
      const currentType = artworkContentType(current);
      replacedBytes = current.length;
      replacedFiles = 1;
      if (!forceReplace && current.length <= maxFileBytes && currentType) return { bytes: current, type: currentType };
    } catch (error) { if (error.code !== 'ENOENT') throw error; }
    const usage = cacheUsageSnapshot ??= await cacheUsage();
    if (usage.files - replacedFiles + 1 > maxCacheFiles || usage.bytes - replacedBytes + bytes.length > maxCacheBytes) {
      throw new Error('cache_limit_reached');
    }
    if (artworkContentType(bytes) !== type) throw new Error('invalid_image_content');
    const temporary = `${target}.${process.pid}.${randomUUID()}.tmp`;
    try {
      const file = await open(temporary, 'wx', 0o640);
      try { await file.writeFile(bytes); await file.sync(); } finally { await file.close(); }
      await rename(temporary, target);
      usage.files += 1 - replacedFiles;
      usage.bytes += bytes.length - replacedBytes;
    } catch (error) {
      await unlink(temporary).catch(() => {});
      throw error;
    }
    return { bytes, type };
  } finally { release(); }
}

async function download(job, options, state) {
  if (options.fixtureDir) {
    const bytes = await fixtureBytes(options.fixtureDir, job.key);
    const type = artworkContentType(bytes);
    if (!type) throw new Error('invalid_fixture_image');
    const cached = await storeImage(job.key, bytes, type);
    recordAsset(state, job, cached.bytes, cached.type);
    updateProviderHealth(state, providerForSource(job.source), 'artwork', 'healthy');
    job.status = 'cached'; job.cachedAt = Date.now(); job.bytes = bytes.length;
    return;
  }
  const provider = providerForSource(job.source);
  if (!providerCanCacheArtwork(provider)) {
    job.status = 'permission_required';
    job.lastError = 'provider_policy_blocks_artwork';
    job.nextAttemptAt = Date.now() + 24 * 60 * 60 * 1000;
    throw new Error(job.lastError);
  }
  if (provider === 'tmdb' && process.env.REPRISE_TMDB_ARTWORK_CACHE_ALLOWED !== 'true') {
    job.status = 'permission_required';
    job.lastError = 'tmdb_artwork_cache_disabled';
    job.nextAttemptAt = Date.now() + 24 * 60 * 60 * 1000;
    throw new Error(job.lastError);
  }
  const circuitOpenUntil = state.providers?.[provider]?.artwork?.circuitOpenUntil || 0;
  if (circuitOpenUntil > Date.now()) {
    job.status = 'provider_unavailable';
    job.lastError = 'circuit_open';
    job.nextAttemptAt = circuitOpenUntil;
    throw new Error(job.lastError);
  }
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      const response = await safeFetch(job.source, { headers: { Accept: 'image/jpeg,image/png,image/webp' },
        signal: AbortSignal.timeout(10000), maxBytes: maxFileBytes },
        ['image.tmdb.org', 'm.media-amazon.com', 'static.tvmaze.com', 'assets.fanart.tv']);
      if (response.status === 429 && attempt < 2) {
        job.retryAfterMs = retryDelay(response, attempt);
        await new Promise(resolve => setTimeout(resolve, job.retryAfterMs));
        continue;
      }
      if (response.status === 429) {
        const error = new Error('http_429');
        error.retryAfterMs = retryDelay(response, attempt);
        throw error;
      }
      if (!response.ok) throw new Error(`http_${response.status}`);
      const declared = response.headers.get('content-type')?.split(';', 1)[0].trim().toLowerCase();
      if (!['image/jpeg', 'image/png', 'image/webp'].includes(declared)) throw new Error('unsupported_content_type');
      const bytes = await readBounded(response, maxFileBytes);
      const actual = artworkContentType(bytes);
      if (!actual || actual !== declared) throw new Error('invalid_image_content');
      const cached = await storeImage(job.key, bytes, actual, Boolean(job.forceRefresh));
      recordAsset(state, job, cached.bytes, cached.type);
      updateProviderHealth(state, providerForSource(job.source), 'artwork', 'healthy');
      job.status = 'cached'; job.cachedAt = Date.now(); job.bytes = bytes.length; job.lastError = null;
      return;
    } catch (error) {
      job.attempts = (job.attempts || 0) + 1;
      job.lastError = error.cause?.code || error.message || error.name;
      const code = String(job.lastError);
      const statusMatch = /^http_(\d{3})$/.exec(code);
      const failureState = classifyArtworkFailure({
        httpStatus: statusMatch ? Number(statusMatch[1]) : undefined,
        errorCode: code,
        providerHealthy: state.providers?.[provider]?.artwork?.status === 'healthy',
      });
      job.status = failureState;
      job.nextAttemptAt = Date.now() + (failureState === 'not_found' ? 7 * 86400000
        : failureState === 'permission_required' || failureState === 'authentication_required' ? 24 * 60 * 60 * 1000
          : artworkRetryDelayMs(job.attempts, error.retryAfterMs || 0));
      const healthStatus = code === 'http_429' ? 'rate_limited'
        : failureState === 'authentication_required' ? 'authentication_required'
          : failureState === 'permission_required' ? 'permission_required'
            : failureState === 'provider_unavailable' ? 'unavailable'
              : failureState === 'temporarily_failed' ? 'degraded' : null;
      if (healthStatus) updateProviderHealth(state, provider, 'artwork', healthStatus, code);
      const retryable = ['temporarily_failed', 'provider_unavailable'].includes(failureState);
      if (attempt === 2 || !retryable) {
        if (!healthStatus && failureState === 'corrupted') updateProviderHealth(state, provider, 'artwork', 'degraded', code);
        throw error;
      }
      await new Promise(resolve => setTimeout(resolve, Math.min(3000, 300 * 2 ** attempt)));
    }
  }
}

function queueJobAssets(row) {
  const source = normalizeArtworkSource(String(row.source_url ?? ''));
  const provider = source ? providerForSource(source) : 'unknown';
  const policy = providerLicense[provider];
  const kind = row.asset_type || 'unknown';
  return {
    key: row.asset_key,
    source: source ?? String(row.source_url ?? ''),
    kinds: new Set([kind]),
    providers: new Set([provider]),
    canonicalEntityIds: new Set(row.media_id ? [row.media_id] : []),
    licenseMetadata: [{ provider, license: policy?.license ?? 'terms_unverified',
      attribution: row.attribution ?? policy?.attribution ?? provider }],
    qualityMetadata: {},
    priority: Number(row.priority) || 10,
    attempts: Number(row.attempt_count) || 0,
    nextAttemptAt: new Date(row.next_attempt_at).getTime() || 0,
    forceRefresh: row.status === 'corrupted',
  };
}

async function updateQueuedArtworkJob(client, row, status, job = {}, details = {}) {
  const query = databaseWriteChain.then(() => client.query(`
    UPDATE artwork_jobs SET
      status = $2,
      attempt_count = COALESCE($3, artwork_jobs.attempt_count),
      next_attempt_at = COALESCE($4, artwork_jobs.next_attempt_at),
      last_attempt_at = COALESCE($5, artwork_jobs.last_attempt_at),
      available_at = $6,
      content_hash = COALESCE($7, artwork_jobs.content_hash),
      last_error = $8,
      updated_at = now()
    WHERE asset_key = $1
  `, [row.asset_key, status, job.attempts ?? null,
    job.nextAttemptAt ? new Date(job.nextAttemptAt) : null,
    job.lastAttemptAt ? new Date(job.lastAttemptAt) : null,
    status === 'available' ? new Date() : null,
    details.contentHash ?? null,
    details.lastError ?? null]));
  databaseWriteChain = query.then(() => undefined, () => undefined);
  await query;
}

async function processQueuedArtworkJobs(client, options, state, checkpoint) {
  const stale = await client.query(`
    UPDATE artwork_jobs SET status = 'pending', next_attempt_at = now(), last_error = 'worker_interrupted', updated_at = now()
    WHERE status = 'downloading' AND updated_at < now() - interval '5 minutes'
    RETURNING asset_key
  `);
  const result = await client.query(`
    SELECT * FROM artwork_jobs
    WHERE status IN ('pending', 'temporarily_failed', 'provider_unavailable', 'not_found', 'corrupted', 'authentication_required')
      AND next_attempt_at <= now()
    AND (repair_id IS NOT NULL OR (priority <= 6 AND requested_at > now() - interval '24 hours'))
    ORDER BY priority, requested_at DESC, asset_key
    LIMIT $1
  `, [Math.min(8, options.limit)]);
  let next = 0;
  let successes = 0;
  let failures = 0;
  const processedKeys = new Set();
  const workers = Array.from({ length: Math.min(artworkConcurrency, result.rows.length) }, async () => {
    while (next < result.rows.length) {
      const row = result.rows[next++];
      processedKeys.add(row.asset_key);
      const job = queueJobAssets(row);
      const allowedSource = normalizeArtworkSource(job.source);
      const provider = allowedSource ? providerForSource(allowedSource) : 'unknown';
      const allowedProvider = provider === row.provider;
      const keyMatches = allowedSource ? artworkCacheKey(allowedSource) === row.asset_key : false;
      if (!allowedSource || !allowedProvider || !keyMatches) {
        await updateQueuedArtworkJob(client, row, 'permission_required', job, { lastError: 'upstream_not_allowed' });
        failures += 1;
        continue;
      }
      const circuitOpenUntil = state.providers?.[provider]?.artwork?.circuitOpenUntil || 0;
      if (circuitOpenUntil > Date.now()) {
        job.status = 'provider_unavailable';
        job.nextAttemptAt = circuitOpenUntil;
        job.lastError = 'circuit_open';
        await updateQueuedArtworkJob(client, row, 'provider_unavailable', job, { lastError: job.lastError });
        failures += 1;
        continue;
      }
      job.lastAttemptAt = Date.now();
      await updateQueuedArtworkJob(client, row, 'downloading', job);
      try {
        const cachedBytes = await readFile(path.join(root, row.asset_key)).catch(error => {
          if (error.code === 'ENOENT') return null;
          throw error;
        });
        const cachedType = cachedBytes ? artworkContentType(cachedBytes) : null;
        if (cachedBytes && cachedType && cachedBytes.length <= maxFileBytes && !job.forceRefresh) {
          recordAsset(state, job, cachedBytes, cachedType, false);
          await updateQueuedArtworkJob(client, row, 'available', job, { contentHash: createHash('sha256').update(cachedBytes).digest('hex') });
          delete state.jobs[row.asset_key];
          successes += 1;
          await checkpoint();
          continue;
        }
        const endpoint = new URL('http://web:3000/api/assets');
        endpoint.searchParams.set('url', job.source);
        endpoint.searchParams.set('type', row.asset_type);
        const response = await fetch(endpoint,{headers:{'x-watchify-maintenance':'repair'},signal:AbortSignal.timeout(6000)});
        if (!response.ok) {
          job.attempts++;
          job.nextAttemptAt = Date.now()+60000;
          throw Error('delivery_deferred');
        }
        const bytes = Buffer.from(await response.arrayBuffer());
        if (!artworkContentType(bytes)) throw Error('invalid_image_content');
        job.contentHash = createHash('sha256').update(bytes).digest('hex');
        const asset = state.assets[row.asset_key];
        await updateQueuedArtworkJob(client, row, 'available', job, { contentHash: asset?.contentHash ?? null });
        delete state.jobs[row.asset_key];
        successes += 1;
      } catch (error) {
        const status = job.status && job.status !== 'cached' ? job.status : 'temporarily_failed';
        const code = String(job.lastError ?? error.cause?.code ?? error.message ?? error.name ?? 'request_failed').slice(0, 100);
        await updateQueuedArtworkJob(client, row, status, job, { lastError: code });
        state.jobs[row.asset_key] = { ...job, status, lastError: code };
        failures += 1;
      }
      await checkpoint();
    }
  });
  await Promise.all(workers);
  await checkpoint(true);
  return { processed: result.rows.length, successes, failures, recoveredStaleDownloads: stale.rowCount ?? 0, processedKeys };
}

async function processRun(options) {
  await mkdir(root, { recursive: true });
  const state = await loadState();
  const checkpoint = makeStateCheckpointer(state);
  let client;
  try { client = await connect(); } catch (error) { if (!options.sourceUrl) throw error; }
  let locked = false;
  try {
    if (client) {
      const lock = await client.query("SELECT pg_try_advisory_lock(hashtext('reprise-artwork-cache')) AS locked");
      if (!lock.rows[0].locked) throw new Error('Another artwork worker already owns the queue.');
      locked = true;
    }
    maxCacheBytes = await activeCacheLimit();
    cacheUsageSnapshot = await cacheUsage();
    if (client) await recheckFailedArtworkProviders(client, state);
    await saveState(state);
    const watchmode = client ? await enrichWatchmode(client, state, options.limit)
      : { success: 0, failure: 0, candidates: 0, enabled: false, creditsUsed: 0, creditLimit: 2500 };
    const queued = client
      ? await processQueuedArtworkJobs(client, options, state, checkpoint)
      : { processed: 0, successes: 0, failures: 0, recoveredStaleDownloads: 0, processedKeys: new Set() };
    if (client && queued.processed >= Math.min(8, options.limit)) {
      await checkpoint(true);
      if (queued.successes > 0) await syncDeliveryIndex(state);
      console.log(JSON.stringify({ queued, enrichment: { deferred: 'artwork_backlog', watchmode }, cacheFiles: cacheUsageSnapshot.files,
        cacheBytes: cacheUsageSnapshot.bytes, omdbRequestsToday: state.omdb.requests, omdbDailyLimit }));
      return { queuedProcessed: queued.processed };
    }
    const enrichment = client
      ? {
          tvmaze: await enrichTvmaze(client, state, options.limit),
          fanart: await enrichFanart(client, state, options.limit),
          trakt: await enrichTrakt(client, state, options.limit),
          watchmode,
        }
      : { tvmaze: { success: 0, failure: 0, candidates: 0 }, fanart: { success: 0, failure: 0, candidates: 0, enabled: false },
        trakt: { success: 0, failure: 0, candidates: 0, enabled: false }, watchmode };
    const discovered = options.priorityMediaIds.length && client ? await discoverFromDatabase(client, state, options) : new Map();
    if (options.sourceUrl) {
      const source = normalizeArtworkSource(options.sourceUrl);
      const key = artworkCacheKey(source);
      discovered.set(key, { key, source, kinds: new Set(['fixture']), priority: 0 });
    }
    if (client && !options.sourceUrl && !options.priorityMediaIds.length) {
      state.jobs = {};
      await checkpoint(true);
      if (queued.successes > 0) await syncDeliveryIndex(state);
      return { queuedProcessed: queued.processed };
    }
    const priorJobs = state.jobs;
    state.jobs = Object.fromEntries(Object.entries(priorJobs).filter(([, job]) =>
      !['available', 'pending'].includes(job.status) &&
      (providerForSource(job.source) !== 'tmdb' || process.env.REPRISE_TMDB_ARTWORK_CACHE_ALLOWED === 'true')));
    const pending = [];
    let alreadyCached = 0;
    for (const [key, job] of discovered) {
      if (queued.processedKeys.has(key)) continue;
      const previous = priorJobs[key];
      if (previous) {
        const provider = providerForSource(job.source);
        const providerHealth = state.providers?.[provider]?.artwork?.status || 'degraded';
        const previousState = previous.status === 'failed'
          ? classifyArtworkFailure({ errorCode: previous.lastError, providerHealthy: providerHealth === 'healthy' })
          : previous.status;
        if (!shouldRequeueArtworkJob(previousState, previous.nextAttemptAt || 0, providerHealth, Date.now())) continue;
      }
      const currentAsset = state.assets[key];
      const expiry = currentAsset?.expiry ? Date.parse(currentAsset.expiry) : Number.NaN;
      const expired = Boolean(currentAsset && job.expiry &&
        (!Number.isFinite(expiry) || expiry <= Date.now()));
      try {
        const bytes = await readFile(path.join(root, key));
        const type = artworkContentType(bytes);
        if (type && bytes.length <= maxFileBytes && !expired) {
          recordAsset(state, job, bytes, type, !currentAsset);
          alreadyCached += 1;
          delete state.jobs[key];
          continue;
        }
      } catch (error) { if (error.code !== 'ENOENT') throw error; }
      pending.push([key, { ...job, forceRefresh: expired, attempts: previous?.attempts || 0 }]);
    }
    pending.sort((a, b) => (a[1].priority ?? 1) - (b[1].priority ?? 1) || (a[1].nextAttemptAt ?? 0) - (b[1].nextAttemptAt ?? 0));
    pending.splice(Math.max(0, options.limit - queued.processed));
    await saveState(state);
    let successes = 0; let failures = 0;
    let nextJob = 0;
    const workers = Array.from({ length: Math.min(artworkConcurrency, pending.length) }, async () => {
      while (nextJob < pending.length) {
        const [key, job] = pending[nextJob++];
        const working = { key, ...job };
        try { await download(working, options, state); delete state.jobs[key]; successes += 1; }
        catch {
          state.jobs[key] = {
            ...working,
            status: working.status || 'temporarily_failed',
            attempts: working.attempts || 1,
            nextAttemptAt: working.nextAttemptAt || Date.now() + artworkRetryDelayMs(working.attempts || 1),
          };
          failures += 1;
        }
        await checkpoint();
      }
    });
    await Promise.all(workers);
    await checkpoint(true);
    if (queued.successes > 0 || alreadyCached > 0 || successes > 0) await syncDeliveryIndex(state);
    const usage = cacheUsageSnapshot;
    console.log(JSON.stringify({ discovered: discovered.size, queued, alreadyCached, attempted: pending.length, successes, failures, enrichment,
      retrying: Object.keys(state.jobs).length, cacheFiles: usage.files, cacheBytes: usage.bytes,
      omdbRequestsToday: state.omdb.requests, omdbDailyLimit }));
    return { queuedProcessed: queued.processed };
  } finally {
    if (locked) await client.query("SELECT pg_advisory_unlock(hashtext('reprise-artwork-cache'))").catch(() => {});
    await client?.end();
  }
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  await mkdir(root, { recursive: true });
  if (!options.watch) return processRun(options);
  for (;;) {
    let result;
    try { result = await processRun(options); }
    catch (error) { console.error(`artwork worker error: ${error.message}`); }
    const batchSize = Math.min(8, options.limit);
    const delay = result?.queuedProcessed >= batchSize ? 1000 : 60000;
    await new Promise(resolve => setTimeout(resolve, delay));
  }
}

main().catch(error => { console.error(`artwork worker stopped: ${error.message}`); process.exitCode = 1; });
