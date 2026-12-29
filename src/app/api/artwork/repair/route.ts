import { randomUUID } from 'node:crypto';
import { open, readdir } from 'node:fs/promises';
import path from 'node:path';
import { eq, inArray, sql } from 'drizzle-orm';
import { revalidatePath } from 'next/cache';
import { activeProfile } from '@/lib/local-session';
import { getDatabase } from '@/lib/db/connection';
import { artworkJobs, artworkSelections, interactionState, mediaProviderMetadata } from '@/lib/db/schema';
import { personalPeople } from '@/lib/cinema/people';
import { personalMatches } from '@/lib/cinema/discovery';
import { tasteSnapshot } from '@/lib/cinema/profile-snapshot';
import { probeProviders } from '@/lib/providers/probe';
import { artworkCacheKey } from '@/lib/media/artwork-cache-key';
import { artworkContentType as imageContentType, normalizeArtworkSource } from '@/lib/media/artwork-source';
import { collectArtworkRequests, enqueueArtworkRequests, type ArtworkRequestCandidate } from '@/lib/media/artwork-queue';

const REPAIR_ID = /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i;
const REPAIR_LIMIT = 40;
type RepairRequest = ArtworkRequestCandidate & { priority: number; sourceMissing?: boolean; repairId?: string; force?: boolean };

export async function GET(request: Request) {
  if (!await activeProfile()) return Response.json({ error: 'sign_in_required' }, { status: 401 });
  const repairId = new URL(request.url).searchParams.get('repairId') ?? '';
  if (!REPAIR_ID.test(repairId)) return Response.json({ error: 'invalid_repair_id' }, { status: 400 });
  const db = getDatabase();
  if (!db) return Response.json({ error: 'database_unavailable' }, { status: 503 });
  const rows = await db.select({
    status: artworkJobs.status,
    assetType: artworkJobs.assetType,
    count: sql<number>`count(*)::int`,
  }).from(artworkJobs).where(eq(artworkJobs.repairId, repairId))
    .groupBy(artworkJobs.status, artworkJobs.assetType);
  const byType: Record<string, Record<string, number>> = {};
  for (const row of rows) {
    byType[row.assetType] ??= {};
    byType[row.assetType][row.status] = Number(row.count);
  }
  const total = rows.reduce((count, row) => count + Number(row.count), 0);
  const available = rows.filter(row => row.status === 'available').reduce((count, row) => count + Number(row.count), 0);
  const remaining = rows.filter(row => ['pending', 'downloading'].includes(row.status))
    .reduce((count, row) => count + Number(row.count), 0);
  const failed = rows.filter(row => ['temporarily_failed', 'provider_unavailable', 'not_found', 'corrupted',
    'authentication_required', 'permission_required'].includes(row.status))
    .reduce((count, row) => count + Number(row.count), 0);
  return Response.json({ repairId, total, available, remaining, failed, complete: remaining === 0, byType });
}

export async function POST(request: Request) {
  const profile = await activeProfile();
  if (!profile) return Response.json({ error: 'sign_in_required' }, { status: 401 });
  const origin = request.headers.get('origin');
  if (origin) {
    try {
      const requestUrl = new URL(request.url);
      const host = (request.headers.get('x-forwarded-host') ?? request.headers.get('host') ?? requestUrl.host)
        .split(',')[0].trim();
      const forwardedProtocol = request.headers.get('x-forwarded-proto')?.split(',')[0].trim();
      const protocol = forwardedProtocol ? `${forwardedProtocol}:` : requestUrl.protocol;
      const requestOrigin = new URL(origin);
      if (requestOrigin.host !== host || requestOrigin.protocol !== protocol) {
        return Response.json({ error: 'origin_not_allowed' }, { status: 403 });
      }
    } catch {
      return Response.json({ error: 'origin_not_allowed' }, { status: 403 });
    }
  }
  const db = getDatabase();
  if (!db) return Response.json({ error: 'database_unavailable' }, { status: 503 });

  let stage = 'provider_checks';
  try {
  const [probes, matches, taste, people, interactions, metadata, selections] = await Promise.all([
    probeProviders(),
    personalMatches(profile),
    tasteSnapshot(profile),
    personalPeople(profile),
    db.select({ mediaId: interactionState.mediaId }).from(interactionState).where(eq(interactionState.profileId, profile)),
    db.select({ mediaId: mediaProviderMetadata.mediaId, provider: mediaProviderMetadata.provider,
      payload: mediaProviderMetadata.payload }).from(mediaProviderMetadata)
      .where(inArray(mediaProviderMetadata.provider, ['tmdb', 'omdb', 'fanart', 'tvmaze'])),
    db.select({ mediaId: artworkSelections.mediaId, provider: artworkSelections.provider,
      assetType: artworkSelections.assetType, sourceUrl: artworkSelections.sourceUrl,
      attribution: artworkSelections.attribution }).from(artworkSelections)
      .where(eq(artworkSelections.profileId, profile)),
  ]);

  const repairId = randomUUID();
  const priorityByMedia = new Map<string, number>();
  matches.slice(0, 24).forEach((match, index) => priorityByMedia.set(match.id, index === 0 ? 0 : 1));
  for (const interest of taste.storyInterests.slice(0, 8)) {
    priorityByMedia.set(interest.representativeMediaId,
      Math.min(priorityByMedia.get(interest.representativeMediaId) ?? 2, 2));
  }
  for (const row of interactions) priorityByMedia.set(row.mediaId, Math.min(priorityByMedia.get(row.mediaId) ?? 3, 3));
  const requests = new Map<string, RepairRequest>();
  for (const row of metadata) {
    const priority = priorityByMedia.get(row.mediaId) ?? 20;
    if (priority > 2) continue;
    for (const item of collectArtworkRequests(row.payload, row.provider, row.mediaId)) {
      const current = requests.get(item.source);
      if (!current || priority < current.priority) {
        requests.set(item.source, { ...item, priority });
      }
    }
  }
  for (const person of [...people.directors, ...people.actors]) {
    if (!person.portraitUrl) continue;
    const [portrait] = collectArtworkRequests({ profileUrl: person.portraitUrl }, 'tmdb', null);
    if (portrait) requests.set(portrait.source, { ...portrait, priority: 2 });
  }
  for (const selection of selections) {
    const source = normalizeArtworkSource(selection.sourceUrl);
    if (source) requests.set(source, {
      source,
      provider: selection.provider,
      mediaId: selection.mediaId,
      assetType: selection.assetType,
      attribution: selection.attribution,
      priority: 0,
    });
  }

  const root = process.env.REPRISE_ASSET_DIR;
  stage = 'catalog_scan';
  const fileNames = new Set(root ? (await readdir(root).catch(() => []))
    .filter(name => /^[\da-f]{64}$/i.test(name)) : []);
  const corrupt = new Set<string>();
  if (root) {
    const possibleKeys = [...requests.keys()].map(source => artworkCacheKey(source)).filter(key => fileNames.has(key));
    for (let offset = 0; offset < possibleKeys.length; offset += 64) {
      await Promise.all(possibleKeys.slice(offset, offset + 64).map(async key => {
        let file;
        try {
          file = await open(path.join(root, key), 'r');
          const bytes = Buffer.alloc(12);
          const { bytesRead } = await file.read(bytes, 0, bytes.length, 0);
          if (!imageContentType(bytes.subarray(0, bytesRead))) corrupt.add(key);
        } catch { corrupt.add(key); }
        finally { await file?.close().catch(() => {}); }
      }));
    }
  }

  const missing = [...requests.values()].flatMap(item => {
    const normalized = normalizeArtworkSource(item.source);
    if (!normalized) return [];
    const key = artworkCacheKey(normalized);
    const sourceMissing = !fileNames.has(key) || corrupt.has(key);
    return sourceMissing ? [{ ...item, source: normalized, sourceMissing, repairId, force: true }] : [];
  }).sort((a, b) => Number(a.priority ?? 20) - Number(b.priority ?? 20) || a.source.localeCompare(b.source));
  const limited = missing.slice(0, REPAIR_LIMIT);
  const healthByProvider = Object.fromEntries(probes.map(probe => [probe.provider,
    probe.metadata === 'healthy' || probe.artwork === 'healthy' ? 'healthy'
      : probe.metadata === 'authentication_required' || probe.artwork === 'authentication_required' ? 'authentication_required'
        : probe.metadata === 'permission_required' || probe.artwork === 'permission_required' ? 'permission_required'
          : probe.metadata === 'rate_limited' || probe.artwork === 'rate_limited' ? 'rate_limited' : 'unavailable'])) as Record<string, 'healthy' | 'degraded' | 'unavailable' | 'authentication_required' | 'rate_limited' | 'permission_required'>;
  stage = 'queue';
  const queued = await enqueueArtworkRequests(limited, { repairId, providerHealth: healthByProvider, force: true });
  revalidatePath('/', 'layout');
  return Response.json({
    repairId,
    providers: probes,
    accepted: queued.accepted,
    queued: queued.queued,
    total: queued.queued,
    available: 0,
    remaining: queued.queued,
    failed: 0,
    complete: queued.queued === 0,
    byType: {},
    remainingUnqueued: Math.max(0, missing.length - limited.length),
    cache: { files: fileNames.size, corruptFilesFound: corrupt.size },
  }, { status: 202 });
  } catch (error) {
    console.error(`[artwork-repair] ${stage} failed (${error instanceof Error ? error.name : 'unknown'}).`);
    return Response.json({ error: 'repair_failed' }, { status: 500 });
  }
}
