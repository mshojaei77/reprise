import 'server-only';
import { and, eq, gte, sql } from 'drizzle-orm';
import { getDatabase } from '@/lib/db/connection';
import { interactionEvents } from '@/lib/db/schema';
import { scoreTasteCandidate } from './taste-model';
import { collectionId, revisionCache, tasteSnapshot } from './profile-snapshot';
import { rerankDiverseCandidates } from './recommendation-ranking';
import { isAutomaticRevisitEligible } from './revisit-policy';

export async function revisitCandidates(profile: string, limit = 12) {
  return (await cachedRevisits(profile, 'rating-revisit-v2')).slice(0, limit);
}

const cachedRevisits = revisionCache(rankRevisits);

async function rankRevisits(profile: string) {
  const { history, taste, preferences } = await tasteSnapshot(profile);
  const db = getDatabase();
  const reviewCutoff = new Date(Date.now() - 14 * 86400000);
  const recentUnknownReviews = db ? await db.select({ mediaId: interactionEvents.mediaId })
    .from(interactionEvents)
    .where(and(
      eq(interactionEvents.profileId, profile),
      eq(interactionEvents.kind, 'watch_date_unknown'),
      gte(interactionEvents.recordedAt, reviewCutoff),
      sql`NOT EXISTS (
        SELECT 1 FROM interaction_events undo
        WHERE undo.reverts_event_id = ${interactionEvents.id}
      )`,
    )) : [];
  const recentlyReviewedIds = new Set(recentUnknownReviews.map(item => item.mediaId));
  const now = new Date();
  const candidates = history.flatMap(title => {
    const state = title.state;
    if (!['movie', 'series'].includes(title.kind) || (state.rating ?? 0) < 8 ||
        !isAutomaticRevisitEligible(state, recentlyReviewedIds.has(title.id), now)) return [];
    const scored = scoreTasteCandidate(taste, { ...title, mediaId: title.id }, preferences);
    if (scored.excluded) return [];
    return [{
      id: title.id, state, features: title.genres ?? [], sources: ['personal-rating'],
      groupId: collectionId(title.providerPayload),
      score: ((state.rating ?? 7) + Math.max(-1, Math.min(1, scored.score)) * 0.3) / 11,
    }];
  });
  const lookup = new Map(candidates.map(item => [item.id, item]));
  return rerankDiverseCandidates(candidates, { limit: 12, maxPerGroup: 1, diversity: 0.12 })
    .map(item => lookup.get(item.id)!);
}
