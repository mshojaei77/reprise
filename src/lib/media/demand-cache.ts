import { readFile, stat, rename, writeFile, unlink, mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import sharp from 'sharp';
import { safeFetch } from '../services/safe-fetch';
import { providerArtworkAccess, providerPolicies } from '../providers/policy';
import { artworkCacheKey } from './artwork-cache-key';
import { foregroundArtworkLookup } from './artwork-foreground';
import { artworkContentType, normalizeArtworkSource } from './artwork-source';
import { getDatabase } from '../db/connection';

const root = process.env.REPRISE_ASSET_DIR || '';
const maximum = Number(process.env.REPRISE_ARTWORK_MAX_BYTES) || 10485760;
const deliveryCacheWritesAllowed = process.env.REPRISE_ARTWORK_DELIVERY_CACHE_WRITE !== 'false';
const mb = 1024 ** 2;
const hosts = { 'image.tmdb.org':'tmdb', 'm.media-amazon.com':'omdb',
  'static.tvmaze.com':'tvmaze', 'assets.fanart.tv':'fanart' } as const;
type Host = keyof typeof hosts;
type Entry = { bytes:number; used:number; hits:number; source:string; expires:number; digest:string };
type Asset = { bytes:Buffer; type:string; digest:string; expires:number };
type DeliveryFailure = { status:number; code:string; retryAfter:number; expires:number };
const metrics = { hits:0, misses:0, upstream:0, joined:0, failures:0, evictions:0, recovered:0,
  lastRecovery:0, writes:0 };
let limit = (Number(process.env.ARTWORK_CACHE_MAX_MB) || 1024) * mb;
let paused = false;
let usage = 0;
const entries = new Map<string,Entry>();
const memory = new Map<string,Asset>();
let memorySize = 0;
const flights = new Map<string,Promise<Asset | null>>();
const blocked = new Map<string,number>();
const failures = new Map<string,DeliveryFailure>();
const circuits = new Map<string,{ errors:number; retry:number; lastSuccess:number }>();
const foreground = Number(process.env.ARTWORK_FOREGROUND_CONCURRENCY) || 6;
const background = Number(process.env.ARTWORK_BACKGROUND_CONCURRENCY) || 2;
const active = [0,0,0];
const waiting: Array<{ priority:number; start:()=>void }> = [];
async function slot<T>(lane:number, priority:number, work:()=>Promise<T>) {
  const capacity = [foreground,background,2][lane];
  if (active[lane] >= capacity) {
    if (waiting.length >= 100) throw Error('busy');
    await new Promise<void>((resolve,reject) => {
      const item = { priority:lane*10+priority, start:()=>{ clearTimeout(timer); resolve(); } };
      const timer = setTimeout(()=>{ waiting.splice(waiting.indexOf(item),1); reject(Error('busy')); },1500);
      waiting.push(item);
      waiting.sort((a,b)=>a.priority-b.priority);
    });
  } else active[lane]++;
  try { return await work(); }
  finally {
    const index = waiting.findIndex(item => Math.floor(item.priority/10) === lane);
    if (index >= 0) waiting.splice(index,1)[0].start();
    else active[lane]--;
  }
}

function policy(source:string) {
  const host = new URL(source).hostname as Host;
  const provider = hosts[host];
  const access = providerArtworkAccess(provider,
    provider !== 'tmdb' || process.env.REPRISE_TMDB_ARTWORK_CACHE_ALLOWED === 'true');
  return {
    host,
    provider,
    ...access,
    canPersist: access.canPersist && deliveryCacheWritesAllowed,
    ttl:(providerPolicies[provider].artworkCacheDays ?? 30)*86400000,
  };
}

let chain = Promise.resolve();
function serialize(work:()=>Promise<void>) {
  const result = chain.then(work);
  chain = result.catch(()=>{});
  return result;
}
const indexPath = join(root,'.delivery-v2.json');
type Checkpoint = {
  limit?: number;
  paused?: boolean;
  reservedBytes?: number;
  reservedFiles?: number;
  entries?: Record<string, Entry>;
};
let checkpointRead: Promise<Checkpoint | null> | undefined;
let diskUsageNeedsRefresh = true;
let indexMtime = 0;
let reservedBytes = 0;
let reservedFiles = 0;
function readCheckpoint() {
  return checkpointRead ??= readFile(indexPath, 'utf8').then(data => JSON.parse(data) as Checkpoint).catch(() => null);
}
async function initialize() {
  await mkdir(root,{recursive:true});
  const saved = await readCheckpoint();
  if (saved?.limit) limit = saved.limit;
  paused = Boolean(saved?.paused);
  reservedBytes = Math.max(0, Number(saved?.reservedBytes) || 0);
  reservedFiles = Math.max(0, Number(saved?.reservedFiles) || 0);
  usage = reservedBytes;
  for (const [key, entry] of Object.entries(saved?.entries ?? {}) as Array<[string, Entry]>) {
    if (!/^[a-f0-9]{64}$/.test(key) || !normalizeArtworkSource(entry.source) ||
        !Number.isSafeInteger(entry.bytes) || entry.bytes <= 0) continue;
    entries.set(key, entry);
    usage += entry.bytes;
  }
  indexMtime = (await stat(indexPath).catch(() => null))?.mtimeMs ?? 0;
  diskUsageNeedsRefresh = false;
}
let ready: Promise<void> | undefined;
function index() {
  return ready ??= initialize().then(() => {
    checkpointRead = undefined;
  });
}
function forget(key:string) {
  const asset = memory.get(key);
  if (asset) memorySize -= asset.bytes.length;
  memory.delete(key);
}
function rememberBlock(key:string, expires:number) {
  blocked.delete(key);
  blocked.set(key,expires);
  while (blocked.size > 4096) blocked.delete(blocked.keys().next().value!);
}
function rememberFailure(key:string, status:number, code:string, retryAfter:number, ttl:number) {
  failures.delete(key);
  failures.set(key,{status,code,retryAfter,expires:Date.now()+ttl});
  while (failures.size > 4096) failures.delete(failures.keys().next().value!);
}
function failureCode(error:unknown) {
  if (!(error instanceof Error)) return 'upstream_error';
  const cause = error.cause;
  const causeCode = cause && typeof cause === 'object' && 'code' in cause ? (cause as {code?:unknown}).code : undefined;
  const ownCode = 'code' in error ? (error as Error & {code?:unknown}).code : undefined;
  const code = causeCode ?? ownCode;
  if (typeof code === 'string' && /^[A-Z0-9_]{2,40}$/.test(code)) return code.toLowerCase();
  if (/^upstream_[a-z0-9_]+$/.test(error.message)) return error.message;
  if (error.message === 'invalid') return 'invalid_image';
  if (error.message === 'busy') return 'delivery_busy';
  if (error.name === 'TimeoutError' || error.message === 'upstream_timeout') return 'upstream_timeout';
  return error.name === 'AbortError' ? 'request_aborted' : 'upstream_error';
}
function retryAfterSeconds(value:string|null, fallback=5) {
  const seconds = Number(value);
  if (Number.isFinite(seconds) && seconds > 0) return Math.ceil(Math.min(3600,seconds));
  const date = value ? Date.parse(value) : NaN;
  return Number.isFinite(date) && date > Date.now()
    ? Math.ceil(Math.min(3600,(date-Date.now())/1000)) : fallback;
}
function deliveryKey(source:string,width:number) {
  return createHash('sha256').update(source+'#webp-v2-'+width).digest('hex');
}
export function artworkDeliveryFailure(source:string,width:number): DeliveryFailure | null {
  const failure = failures.get(deliveryKey(source,width));
  if (!failure || failure.expires <= Date.now()) {
    if (failure) failures.delete(deliveryKey(source,width));
    return null;
  }
  return failure;
}
async function makeSpace(bytes:number, purge=false) {
  const high = limit * .9;
  const now = Date.now();
  if (!purge && usage + bytes <= high) return;
  const candidates = [...entries].filter(([key,entry])=>!flights.has(key) &&
    (entry.expires <= now || now-entry.used > (purge ? 86400000 : 10000)));
  const value = (entry:Entry)=>entry.expires <= now ? 0 :
    (1+Math.log1p(entry.hits)) / (1+Math.max(0,now-entry.used)/3600000) / Math.sqrt(entry.bytes);
  candidates.sort((a,b)=>value(a[1])-value(b[1]));
  for (const [key,entry] of candidates) {
    if (!purge && usage + bytes <= limit * .8) break;
    try { await unlink(join(root,key)); }
    catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') continue; }
    entries.delete(key);
    forget(key);
    usage -= entry.bytes;
    metrics.evictions++;
  }
}
async function checkpoint() {
  const temp = indexPath + '.' + randomUUID();
  await writeFile(temp,JSON.stringify({limit,paused,reservedBytes,reservedFiles,entries:Object.fromEntries(entries)}));
  await rename(temp,indexPath);
  indexMtime = (await stat(indexPath).catch(() => null))?.mtimeMs ?? indexMtime;
  diskUsageNeedsRefresh = false;
}
let dirty = false;
function scheduleSave() {
  if (dirty) return;
  dirty = true;
  setTimeout(()=>{dirty=false; void serialize(checkpoint).catch(()=>{});},1000).unref();
}
async function refreshDiskUsage() {
  const currentMtime = (await stat(indexPath).catch(() => null))?.mtimeMs ?? 0;
  if (currentMtime === indexMtime && !diskUsageNeedsRefresh) return;
  const saved = await readFile(indexPath, 'utf8').then(data => JSON.parse(data) as Checkpoint).catch(() => null);
  if (saved) {
    entries.clear();
    usage = Math.max(0, Number(saved.reservedBytes) || 0);
    reservedBytes = usage;
    reservedFiles = Math.max(0, Number(saved.reservedFiles) || 0);
    if (Number.isFinite(saved.limit) && saved.limit! > 0) limit = saved.limit!;
    paused = Boolean(saved.paused);
    for (const [key, entry] of Object.entries(saved.entries ?? {})) {
      if (!/^[a-f0-9]{64}$/.test(key) || !normalizeArtworkSource(entry.source) ||
          !Number.isSafeInteger(entry.bytes) || entry.bytes <= 0) continue;
      entries.set(key, entry);
      usage += entry.bytes;
    }
  }
  indexMtime = currentMtime;
  diskUsageNeedsRefresh = false;
}
export async function cacheStats() {
  await index();
  await serialize(refreshDiskUsage);
  return { ...metrics, usage, limit, paused, readOnly:!deliveryCacheWritesAllowed, files:entries.size + reservedFiles, memorySize, active,
    waiting:waiting.length, hosts:Object.fromEntries(circuits) };
}
export async function configureCache(action:string) {
  await index();
  await serialize(refreshDiskUsage);
  if (!deliveryCacheWritesAllowed) {
    if (action === 'toggle') paused = !paused;
    return;
  }
  await serialize(async()=>{
    if (action === 'toggle') paused = !paused;
    if (['512','1024','2048'].includes(action)) limit = Number(action)*mb;
    await makeSpace(0,action === 'clear');
    await checkpoint();
  });
}

async function fromDisk(key:string, source:string, entry = entries.get(key)):Promise<Asset|null> {
  if (entry && entry.expires <= Date.now()) return null;
  const info = await stat(join(root,key)).catch(()=>null);
  if (!info || info.size > maximum || info.mtimeMs + policy(source).ttl <= Date.now()) return null;
  const bytes = await readFile(join(root,key)).catch(()=>null);
  const type = bytes && artworkContentType(bytes);
  if (!bytes || !type) return null;
  const digest = createHash('sha256').update(bytes).digest('hex');
  if (entry?.digest && entry.digest !== digest) return null;
  return { bytes,type,digest,expires:Math.min(entry?.expires ?? Infinity,info.mtimeMs + policy(source).ttl) };
}

async function acquire(source:string,key:string,priority:number,original:string,width:number) {
  const { host, canRetrieve, canUseCache, canPersist, ttl } = policy(source);
  if (!canRetrieve) return null;
  const local = canUseCache ? await fromDisk(key,source) : null;
  if (local) { metrics.hits++; return local; }
  metrics.misses++;
  const blockedUntil = blocked.get(key) ?? 0;
  if (blockedUntil > Date.now()) return null;
  if (blockedUntil) blocked.delete(key);
  const health = circuits.get(host) ?? {errors:0,retry:0,lastSuccess:0};
  circuits.set(host,health);
  const localSource = canUseCache
    ? await fromDisk(artworkCacheKey(original),original)
      ?? (original !== source ? await fromDisk(artworkCacheKey(source),source) : null)
    : null;
  if (!localSource && health.retry > Date.now()) return null;

  try {
    let bytes = localSource?.bytes;
    if (!bytes) {
      metrics.upstream++;
      const response = await safeFetch(source,{ signal:AbortSignal.timeout(2400),maxBytes:maximum },[host]);
      if (!response.ok) {
        if (response.status === 404) {
          rememberBlock(key,Date.now()+3600000);
          rememberFailure(key,404,'upstream_not_found',0,3600000);
          return null;
        }
        const retryAfter = response.status === 429 ? retryAfterSeconds(response.headers.get('retry-after'),60) : 5;
        if (response.status === 429) health.retry = Date.now()+retryAfter*1000;
        metrics.failures++;
        health.errors++;
        rememberBlock(key,Date.now()+retryAfter*1000);
        rememberFailure(key,response.status >= 500 ? 503 : 502,
          response.status === 429 ? 'upstream_rate_limited' : `upstream_http_${response.status}`,
          retryAfter,retryAfter*1000);
        return null;
      }
      bytes = Buffer.from(await response.arrayBuffer());
      if (artworkContentType(bytes) !== response.headers.get('content-type')?.split(';')[0]) throw Error('invalid');
    }
    const input = bytes;
    const optimized = await slot(2,priority,async()=>{
      const image = sharp(input,{limitInputPixels:24000000,failOn:'warning'});
      const meta = await image.metadata();
      if (!['jpeg','png','webp'].includes(meta.format) || !meta.width || !meta.height) throw Error('invalid');
      if (meta.format === 'webp' && meta.width <= width) {
        await image.stats();
        return input;
      }
      const output = await image.resize({width,withoutEnlargement:true}).webp({quality:81}).toBuffer();
      return output.length < input.length || meta.width > width ? output : input;
    });
    if (health.errors) { metrics.recovered++; metrics.lastRecovery=Date.now(); }
    health.errors=0;
    health.retry=0;
    health.lastSuccess=Date.now();
    const digest = createHash('sha256').update(optimized).digest('hex');
    const expires = localSource?.expires ?? Date.now()+ttl;
    if (canPersist) {
      const persist = async () => serialize(async()=>{
        const db = getDatabase();
        if (!db) return;
        await db.transaction(async tx => {
          const lock = await tx.execute<{ locked: boolean }>(sql`
            SELECT pg_try_advisory_xact_lock(hashtext('reprise-artwork-cache')) AS locked
          `);
          if (!lock.rows[0]?.locked) { diskUsageNeedsRefresh = true; return; }
          await refreshDiskUsage();
          await makeSpace(optimized.length);
          if (usage+optimized.length > limit) return;
          const target = join(root,key);
          const temp = target+'.delivery-'+randomUUID()+'.tmp';
          try {
            await writeFile(temp,optimized,{flag:'wx'});
            await rename(temp,target);
            usage += optimized.length - (entries.get(key)?.bytes ?? 0);
            entries.set(key,{source,bytes:optimized.length,used:Date.now(),hits:1,expires,digest});
            metrics.writes++;
            scheduleSave();
          } finally { await unlink(temp).catch(()=>{}); }
        });
      });
      void index().then(persist).catch(()=>{});
    }
    return {bytes:optimized,type:artworkContentType(optimized)!,digest,expires};
  } catch (error) {
    metrics.failures++;
    health.errors++;
    if (health.errors >= 3) health.retry=Math.max(health.retry,Date.now()+12000+Math.random()*4000);
    const code = failureCode(error);
    const retryAfter = 5;
    rememberBlock(key,Date.now()+retryAfter*1000);
    rememberFailure(key,code === 'invalid_image' ? 502 : 503,code,retryAfter,retryAfter*1000);
    return null;
  }
}

export async function deliver(source:string,original:string,width:number,priority:number) {
  if (!root || !normalizeArtworkSource(source) || !normalizeArtworkSource(original)) return null;
  const access = policy(source);
  if (!access.canRetrieve) return null;
  const key = deliveryKey(source,width);
  const entry = entries.get(key);
  if (entry && access.canPersist) { entry.hits++; entry.used=Date.now(); scheduleSave(); }
  const hot = memory.get(key);
  if (access.canUseCache && hot && hot.expires>Date.now()) {
    failures.delete(key);
    metrics.hits++;
    memory.delete(key);
    memory.set(key,hot);
    return hot;
  }
  if (flights.has(key)) { metrics.joined++; return flights.get(key)!; }
  const pending = (async()=>{
    if (priority >= 3 && access.canPersist) {
      await index();
      if (paused || waiting.length || active[0] || usage >= limit*.9) return null;
    }
    return foregroundArtworkLookup({
      reconcile: access.canUseCache ? index : async () => {},
      lookup: async () => {
        if (!access.canUseCache) return null;
        const local = await fromDisk(key, source);
        if (local) metrics.hits++;
        return local;
      },
      acquire: () => slot(priority>=3 ? 1 : 0,priority,()=>acquire(source,key,priority,original,width)),
    });
  })().catch(()=>null);
  flights.set(key,pending);
  try {
    const result = await pending;
    if (result && access.canUseCache) {
      failures.delete(key);
      const previous = memory.get(key);
      if (previous) memorySize -= previous.bytes.length;
      memory.set(key,result);
      memorySize+=result.bytes.length;
      while(memorySize > 32*mb && memory.size) forget(memory.keys().next().value!);
    }
    return result;
  } finally { flights.delete(key); }
}
