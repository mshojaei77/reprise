import 'server-only';
import { and, desc, eq, gt, isNotNull, or } from 'drizzle-orm';
import { getDatabase } from '@/lib/db/connection';
import { interactionState, media } from '@/lib/db/schema';
import { revisionCache } from './profile-snapshot';

export async function getRewatches(profileId?: string) {
  return profileId ? cachedRewatches(profileId, `rewatch-v1:${new Date().toISOString().slice(0, 10)}`)
    : { recommendations: [], unavailable: false, yearAgo: Date.now() - 365 * 86400000 };
}

const cachedRewatches = revisionCache(rankRewatches);

async function rankRewatches(profileId: string) {
  const yearAgo = Date.now() - 365 * 86400000;
  const db = getDatabase();
  const watchHistory = db && profileId ? await db.select({
    mediaId: media.id, mediaType: media.kind, title: media.title, rating: interactionState.rating,
    watchCount: interactionState.watchCount, unknownDateWatchCount: interactionState.unknownDateWatchCount,
    lastWatchedAt: interactionState.lastWatchedAt,
  }).from(interactionState).innerJoin(media, eq(interactionState.mediaId, media.id)).where(and(
    eq(interactionState.profileId, profileId),
    eq(interactionState.hidden, false),
    eq(interactionState.notInterested, false),
    gt(interactionState.watchCount, 0),
    or(isNotNull(interactionState.lastWatchedAt), gt(interactionState.unknownDateWatchCount, 0)),
  )).orderBy(desc(interactionState.lastWatchedAt), media.id).limit(500) : [];

  let recommendations: { mediaId: string; title: string; score: number; reasons: string[] }[] = [];
  let unavailable = false;
  if (watchHistory.length) {
    try {
      if (!process.env.RECOMMENDER_URL || !process.env.RECOMMENDER_API_TOKEN) throw new Error('Unconfigured');
      const response = await fetch(new URL('/v1/recommendations/rewatches', process.env.RECOMMENDER_URL), {
        method: 'POST', redirect: 'error', signal: AbortSignal.timeout(3000), cache: 'no-store',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${process.env.RECOMMENDER_API_TOKEN}`,
        },
        body: JSON.stringify({ watchHistory }),
      });
      if (!response.ok) throw new Error('Recommender unavailable');
      const result = await response.json();
      const history = new Map(watchHistory.map(item => [item.mediaId, item.title]));
      if (!Array.isArray(result.recommendations) || result.recommendations.length > 10) throw new Error('Invalid recommendations');
      recommendations = result.recommendations.map((value: unknown) => {
        if (!value || typeof value !== 'object') throw new Error('Invalid recommendation');
        const { mediaId, score, reasons } = value as Record<string, unknown>;
        if (typeof mediaId !== 'string' || typeof score !== 'number' || !Number.isFinite(score)
          || !Array.isArray(reasons) || !reasons.every((reason: unknown) => typeof reason === 'string')) {
          throw new Error('Invalid recommendation');
        }
        const title = history.get(mediaId);
        if (!title) throw new Error('Unknown recommendation');
        return { mediaId, title, score, reasons };
      });
    } catch {
      unavailable = true;
    }
  }
  return { recommendations, unavailable, yearAgo };
}
