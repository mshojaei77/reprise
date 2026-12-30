import 'server-only';

import { and, asc, desc, eq, inArray, or, sql } from 'drizzle-orm';
import { getDatabase } from '@/lib/db/connection';
import { interactionState, media, mediaIdentifiers, mediaProviderMetadata } from '@/lib/db/schema';
import { titlesById } from './catalog';
import { HIGH_RATED_THRESHOLD } from './rating-rules';
import { positiveRatingWeight } from './taste-model';

type RelatedRecord = {
  tmdbId: number;
  title: string;
  year: number | null;
};

type RankedRelated = RelatedRecord & {
  kind: 'movie' | 'series';
  seedTitle: string;
  score: number;
};

export async function traktRelatedPicks(profile?: string) {
  const db = getDatabase();
  if (!db || !profile || !process.env.TRAKT_CLIENT_ID) return [];

  const seeds = await db.select({
    mediaId: media.id,
    title: media.title,
    kind: media.kind,
    favorite: interactionState.favorite,
    liked: interactionState.liked,
    wouldRecommend: interactionState.wouldRecommend,
    rating: interactionState.rating,
    payload: mediaProviderMetadata.payload,
  }).from(interactionState)
    .innerJoin(media, eq(media.id, interactionState.mediaId))
    .innerJoin(mediaProviderMetadata, and(
      eq(mediaProviderMetadata.mediaId, media.id),
      eq(mediaProviderMetadata.provider, 'trakt'),
      eq(mediaProviderMetadata.status, 'complete'),
    ))
    .where(and(
      eq(interactionState.profileId, profile),
      eq(interactionState.hidden, false),
      eq(interactionState.notInterested, false),
      inArray(media.kind, ['movie', 'series']),
      or(eq(interactionState.favorite, true), eq(interactionState.liked, true),
        eq(interactionState.wouldRecommend, true), sql`${interactionState.rating} > ${HIGH_RATED_THRESHOLD}`),
    ))
    .orderBy(desc(interactionState.favorite), desc(interactionState.rating), desc(interactionState.liked), asc(media.title))
    .limit(12);

  const bestByExternalId = new Map<string, RankedRelated>();
  for (const seed of seeds) {
    const payload = seed.payload as Record<string, unknown>;
    if (payload.source !== 'trakt-related' || !Array.isArray(payload.related)) continue;
    const weight = seed.favorite ? 1.15 : seed.liked ? 1.05 : seed.wouldRecommend ? 1
      : positiveRatingWeight(seed.rating ?? 0);
    payload.related.slice(0, 20).forEach((value, index) => {
      if (!value || typeof value !== 'object') return;
      const related = value as Partial<RelatedRecord>;
      if (!Number.isSafeInteger(related.tmdbId) || Number(related.tmdbId) <= 0 || typeof related.title !== 'string' || !related.title.trim()) return;
      const key = `${seed.kind}:${related.tmdbId}`;
      const score = weight / (index + 1);
      const previous = bestByExternalId.get(key);
      if (!previous || score > previous.score) bestByExternalId.set(key, {
        tmdbId: Number(related.tmdbId),
        title: related.title.trim().slice(0, 240),
        year: Number.isInteger(related.year) ? Number(related.year) : null,
        kind: seed.kind as 'movie' | 'series',
        seedTitle: seed.title,
        score,
      });
    });
  }
  if (!bestByExternalId.size) return [];

  const related = [...bestByExternalId.values()].sort((a, b) => b.score - a.score || a.title.localeCompare(b.title));
  const externalIds = [...new Set(related.map(item => String(item.tmdbId)))];
  const identities = await db.select({
    mediaId: mediaIdentifiers.mediaId,
    kind: mediaIdentifiers.kind,
    externalId: mediaIdentifiers.externalId,
  }).from(mediaIdentifiers).where(and(
    eq(mediaIdentifiers.provider, 'tmdb'),
    inArray(mediaIdentifiers.externalId, externalIds),
    inArray(mediaIdentifiers.kind, ['movie', 'series']),
  ));
  const titleById = new Map(related.map(item => [`${item.kind}:${item.tmdbId}`, item]));
  const candidateById = new Map<string, RankedRelated>();
  for (const identity of identities) {
    const item = titleById.get(`${identity.kind}:${identity.externalId}`);
    if (item && !candidateById.has(identity.mediaId)) candidateById.set(identity.mediaId, item);
  }
  const candidateIds = [...candidateById.entries()].sort((a, b) => b[1].score - a[1].score || a[0].localeCompare(b[0]))
    .map(([id]) => id);
  if (!candidateIds.length) return [];

  const alreadyKnown = await db.select({ mediaId: interactionState.mediaId }).from(interactionState).where(and(
    eq(interactionState.profileId, profile),
    inArray(interactionState.mediaId, candidateIds),
    or(eq(interactionState.hidden, true), eq(interactionState.notInterested, true),
      eq(interactionState.watchlisted, true), sql`${interactionState.watchCount} > 0`, sql`${interactionState.rating} IS NOT NULL`),
  ));
  const excluded = new Set(alreadyKnown.map(row => row.mediaId));
  const localCandidates = candidateIds.filter(id => !excluded.has(id));
  const titles = await titlesById(localCandidates);
  return localCandidates.flatMap(id => {
    const title = titles.get(id);
    const item = candidateById.get(id);
    return title && item ? [{
      title,
      description: `Related on Trakt to ${item.seedTitle}`,
      reason: `Trakt related-title data matched by TMDB ID to your local catalog; seed title: ${item.seedTitle}.`,
      showFeedback: true,
    }] : [];
  }).slice(0, 8);
}
