import 'server-only';

import { and, eq, inArray, sql } from 'drizzle-orm';
import { getDatabase } from '@/lib/db/connection';
import { artworkJobs } from '@/lib/db/schema';
import { providerHealthSnapshot } from '@/lib/providers/health';
import { providerCanCacheArtwork } from '@/lib/providers/policy';
import { artworkCacheKey } from './artwork-cache-key';
import { normalizeArtworkSource } from './artwork-source';
import { shouldRequeueArtworkJob, type ArtworkJobState, type ArtworkProviderHealth } from './artwork-recovery';

const mediaIdPattern = /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i;
const assetTypes = new Set(['poster', 'backdrop', 'portrait', 'logo', 'story', 'episode', 'unknown']);
const hostProviders: Record<string, string> = {
  'image.tmdb.org': 'tmdb',
  'm.media-amazon.com': 'omdb',
  'assets.fanart.tv': 'fanart',
  'static.tvmaze.com': 'tvmaze',
};

export type ArtworkQueueInput = {
  source: string;
  mediaId?: string | null;
  assetType?: string;
  attribution?: string | null;
  priority?: number;
  repairId?: string | null;
  force?: boolean;
  sourceMissing?: boolean;
  providerHealth?: ArtworkProviderHealth;
};

export type ArtworkRequestCandidate = {
  source: string;
  provider: string;
  mediaId: string | null;
  assetType: string;
  attribution: string | null;
};

export function collectArtworkRequests(payload: unknown, provider: string, mediaId: string | null): ArtworkRequestCandidate[] {
  const found = new Map<string, ArtworkRequestCandidate>();
  const visit = (value: unknown) => {
    if (Array.isArray(value)) {
      for (const item of value) visit(item);
      return;
    }
    if (!value || typeof value !== 'object') return;
    for (const [key, child] of Object.entries(value)) {
      const assetType = ({
        posterUrl: 'poster', backdropUrl: 'backdrop', profileUrl: 'portrait', logoUrl: 'logo',
        representativeArtwork: 'story',
        imageUrl: provider === 'tvmaze' ? 'poster' : undefined,
        episodeImageUrl: provider === 'tvmaze' ? 'episode' : undefined,
      } as Record<string, string | undefined>)[key];
      if (assetType && typeof child === 'string') {
        const source = normalizeArtworkSource(child);
        const sourceProvider = source ? hostProviders[new URL(source).hostname] : undefined;
        if (source && sourceProvider === provider && providerCanCacheArtwork(provider)
          && (provider !== 'tmdb' || process.env.REPRISE_TMDB_ARTWORK_CACHE_ALLOWED === 'true')) {
          const item = value as Record<string, unknown>;
          found.set(source, {
            source,
            provider,
            mediaId,
            assetType,
            attribution: typeof item.copyright === 'string' ? item.copyright.slice(0, 500)
              : typeof item.attribution === 'string' ? item.attribution.slice(0, 500) : null,
          });
        }
      }
      visit(child);
    }
  };
  visit(payload);
  return [...found.values()];
}

export async function enqueueArtworkJob(input: ArtworkQueueInput) {
  const db = getDatabase();
  const source = normalizeArtworkSource(input.source);
  if (!db || !source) return { queued: false, state: 'not_requested' as ArtworkJobState };
  const provider = hostProviders[new URL(source).hostname];
  if (!provider || !providerCanCacheArtwork(provider)) {
    return { queued: false, state: 'permission_required' as ArtworkJobState };
  }
  const mediaId = input.mediaId && mediaIdPattern.test(input.mediaId) ? input.mediaId : null;
  const assetType = input.assetType && assetTypes.has(input.assetType) ? input.assetType : 'unknown';
  const attribution = typeof input.attribution === 'string' ? input.attribution.trim().slice(0, 500) || null : null;
  const priority = Number.isFinite(input.priority) ? Math.min(1000, Math.max(0, Math.trunc(input.priority!))) : 10;
  const assetKey = artworkCacheKey(source);
  const now = new Date();
  const healthValue = input.providerHealth ?? (await providerHealthSnapshot()).providers[provider]?.artwork?.status;
  const providerHealth = (healthValue as ArtworkProviderHealth | undefined) ?? 'degraded';
  const [existing] = await db.select().from(artworkJobs).where(eq(artworkJobs.assetKey, assetKey)).limit(1);

  if (!existing) {
    await db.insert(artworkJobs).values({
      assetKey, sourceUrl: source, provider, mediaId, assetType, priority,
      attribution,
      status: 'pending', nextAttemptAt: now, repairId: input.repairId ?? null,
      requestedAt: now, updatedAt: now,
    }).onConflictDoNothing();
    return { queued: true, state: 'pending' as ArtworkJobState, assetKey };
  }

  if (existing.status === 'pending') {
    const nextPriority = Math.min(existing.priority, priority);
    if (nextPriority < existing.priority || (input.repairId && existing.repairId !== input.repairId)) {
      await db.update(artworkJobs).set({
        priority: nextPriority,
        repairId: input.repairId ?? existing.repairId,
        requestedAt: nextPriority < existing.priority ? now : existing.requestedAt,
        updatedAt: now,
      }).where(eq(artworkJobs.assetKey, assetKey));
    }
    return { queued: false, state: 'pending' as ArtworkJobState, assetKey };
  }

  const existingState = input.sourceMissing && existing.status === 'available' ? 'corrupted' : existing.status;
  const requeue = shouldRequeueArtworkJob(existingState, existing.nextAttemptAt.getTime(), providerHealth, now.getTime(),
    Boolean(input.force || input.sourceMissing));
  if (!requeue) {
    if (input.repairId && existing.repairId !== input.repairId) {
      await db.update(artworkJobs).set({ repairId: input.repairId, updatedAt: now }).where(eq(artworkJobs.assetKey, assetKey));
    }
    return { queued: false, state: existingState as ArtworkJobState, assetKey };
  }

  await db.update(artworkJobs).set({
    sourceUrl: source,
    provider,
    mediaId: mediaId ?? existing.mediaId,
    assetType: assetType === 'unknown' ? existing.assetType : assetType,
    attribution: attribution ?? existing.attribution,
    priority: Math.min(existing.priority, priority),
    status: 'pending',
    nextAttemptAt: now,
    lastAttemptAt: existing.lastAttemptAt,
    lastError: null,
    repairId: input.repairId ?? existing.repairId,
    requestedAt: now,
    updatedAt: now,
  }).where(eq(artworkJobs.assetKey, assetKey));
  return { queued: true, state: 'pending' as ArtworkJobState, assetKey };
}

export async function enqueueArtworkRequests(
  inputs: ArtworkQueueInput[],
  options: { repairId: string; providerHealth: Record<string, ArtworkProviderHealth>; force?: boolean },
) {
  const db = getDatabase();
  if (!db) return { accepted: 0, queued: 0 };
  const unique = new Map<string, { assetKey: string; input: ArtworkQueueInput; provider: string; source: string }>();
  for (const input of inputs) {
    const source = normalizeArtworkSource(input.source);
    if (!source) continue;
    const provider = hostProviders[new URL(source).hostname];
    if (!provider || !providerCanCacheArtwork(provider)) continue;
    const assetKey = artworkCacheKey(source);
    const previous = unique.get(assetKey);
    const priority = Number.isFinite(input.priority) ? Math.min(1000, Math.max(0, Math.trunc(input.priority!))) : 10;
    const previousPriority = previous && Number.isFinite(previous.input.priority)
      ? Math.min(1000, Math.max(0, Math.trunc(previous.input.priority!))) : 10;
    const selected = previous && previousPriority <= priority ? previous.input : input;
    unique.set(assetKey, {
      assetKey,
      input: { ...selected, priority: Math.min(priority, previousPriority) },
      provider,
      source,
    });
  }
  const rows = [...unique.values()];
  let queued = 0;
  const now = new Date();
  for (let offset = 0; offset < rows.length; offset += 300) {
    const batch = rows.slice(offset, offset + 300);
    const inserted = await db.insert(artworkJobs).values(batch.map(({ assetKey, input, provider, source }) => ({
      assetKey,
      sourceUrl: source,
      provider,
      mediaId: input.mediaId && mediaIdPattern.test(input.mediaId) ? input.mediaId : null,
      assetType: input.assetType && assetTypes.has(input.assetType) ? input.assetType : 'unknown',
      attribution: typeof input.attribution === 'string' ? input.attribution.trim().slice(0, 500) || null : null,
      priority: Number.isFinite(input.priority) ? Math.min(1000, Math.max(0, Math.trunc(input.priority!))) : 10,
      status: 'pending' as const,
      nextAttemptAt: now,
      repairId: options.repairId,
      requestedAt: now,
      updatedAt: now,
    }))).onConflictDoNothing().returning({ assetKey: artworkJobs.assetKey });
    queued += inserted.length;
    const insertedKeys = new Set(inserted.map(item => item.assetKey));

    const keys = batch.map(item => item.assetKey);
    const existing = await db.select({
      assetKey: artworkJobs.assetKey,
      provider: artworkJobs.provider,
      status: artworkJobs.status,
      nextAttemptAt: artworkJobs.nextAttemptAt,
      priority: artworkJobs.priority,
      repairId: artworkJobs.repairId,
    }).from(artworkJobs).where(inArray(artworkJobs.assetKey, keys));
    const byPriority = new Map<number, string[]>();
    const pendingByPriority = new Map<number, string[]>();
    for (const job of existing) {
      if (insertedKeys.has(job.assetKey)) continue;
      const input = unique.get(job.assetKey)?.input;
      if (!input) continue;
      if (job.status === 'pending') {
        const requestedPriority = Number.isFinite(input.priority)
          ? Math.min(1000, Math.max(0, Math.trunc(input.priority!))) : 10;
        const priority = Math.min(job.priority, requestedPriority);
        if (priority < job.priority || job.repairId !== options.repairId) {
          pendingByPriority.set(priority, [...(pendingByPriority.get(priority) ?? []), job.assetKey]);
        }
        continue;
      }
      const providerHealth = options.providerHealth[job.provider] ?? 'degraded';
      const effectiveState = input.sourceMissing && job.status === 'available' ? 'corrupted' : job.status;
      if (!shouldRequeueArtworkJob(effectiveState as ArtworkJobState, job.nextAttemptAt.getTime(),
        providerHealth, now.getTime(), Boolean(options.force || input.sourceMissing))) continue;
      const priority = Number.isFinite(input.priority) ? Math.min(job.priority, Math.max(0, Math.trunc(input.priority!))) : job.priority;
      byPriority.set(priority, [...(byPriority.get(priority) ?? []), job.assetKey]);
    }
    for (const [priority, assetKeys] of pendingByPriority) {
      await db.update(artworkJobs).set({
        priority,
        repairId: options.repairId,
        requestedAt: now,
        updatedAt: now,
      }).where(and(inArray(artworkJobs.assetKey, assetKeys), eq(artworkJobs.status, 'pending')));
    }
    for (const [priority, assetKeys] of byPriority) {
      const updated = await db.update(artworkJobs).set({
        status: 'pending',
        priority,
        nextAttemptAt: now,
        repairId: options.repairId,
        lastError: null,
        updatedAt: now,
      }).where(and(
        inArray(artworkJobs.assetKey, assetKeys),
        sql`${artworkJobs.status} <> 'permission_required'`,
      )).returning({ assetKey: artworkJobs.assetKey });
      queued += updated.length;
    }
  }
  return { accepted: rows.length, queued };
}
