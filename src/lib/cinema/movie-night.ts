import 'server-only';
import { and, eq, isNull, or } from 'drizzle-orm';
import { getDatabase } from '@/lib/db/connection';
import { movieNightVotes, profileBlends, profiles } from '@/lib/db/schema';
import { personalMatches } from './discovery';
import { titlesById, type Title } from './catalog';
import { rankBlendCandidates } from './blend-ranking';

export type MovieNightItem = {
  title: Title;
  description: string;
  reason: string;
  recommendationSource: string;
  redundancy: number;
  rerank_score: number;
  voteA: 'yes' | 'maybe' | 'veto' | null;
  voteB: 'yes' | 'maybe' | 'veto' | null;
};

export async function movieNightForProfile(profile: string): Promise<{
  blendId: string;
  profileAId: string;
  profileBId: string;
  partnerName: string;
  items: MovieNightItem[];
} | null> {
  const db = getDatabase();
  if (!db) return null;
  const [blend] = await db.select().from(profileBlends).where(and(
    or(eq(profileBlends.profileAId, profile), eq(profileBlends.profileBId, profile)),
    isNull(profileBlends.revokedAt),
  )).limit(1);
  if (!blend) return null;
  const partnerId = blend.profileAId === profile ? blend.profileBId : blend.profileAId;
  const [[partner], [forA, forB]] = await Promise.all([
    db.select({ name: profiles.name }).from(profiles).where(eq(profiles.id, partnerId)).limit(1),
    Promise.all([personalMatches(blend.profileAId, 120), personalMatches(blend.profileBId, 120)]),
  ]);
  if (!partner) return null;
  const votes = await db.select({ mediaId: movieNightVotes.mediaId, profileId: movieNightVotes.profileId, vote: movieNightVotes.vote })
    .from(movieNightVotes).where(eq(movieNightVotes.blendId, blend.id));
  const voteByKey = new Map(votes.map(item => [`${item.profileId}:${item.mediaId}`, item.vote]));
  const byB = new Map(forB.map(match => [match.id, match]));
  const mutual = rankBlendCandidates(forA.flatMap(match => {
    const other = byB.get(match.id);
    return other ? [{ id: match.id, scoreA: match.score, scoreB: other.score }] : [];
  }));
  const titles = await titlesById(mutual.map(match => match.id));
  const left = new Map(forA.map(match => [match.id, match]));
  const items = mutual.flatMap(match => {
    const title = titles.get(match.id);
    const matchA = left.get(match.id);
    const matchB = byB.get(match.id);
    if (!title || !matchA || !matchB) return [];
    return [{
      title,
      description: 'Recommended by both current taste profiles',
      reason: `Profile A: ${matchA.short_reason} · Profile B: ${matchB.short_reason}`,
      recommendationSource: 'cinema_blend',
      redundancy: Math.max(0, 1 - match.score),
      rerank_score: match.score,
      voteA: voteByKey.get(`${blend.profileAId}:${match.id}`) ?? null,
      voteB: voteByKey.get(`${blend.profileBId}:${match.id}`) ?? null,
    }];
  });
  return { blendId: blend.id, profileAId: blend.profileAId, profileBId: blend.profileBId, partnerName: partner.name, items };
}
