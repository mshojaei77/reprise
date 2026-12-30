import { describe, expect, it } from 'vitest';
import { fairBlendScore, rankBlendCandidates, rankMovieNightVotes } from './blend-ranking';

describe('consenting Cinema Blend ranking', () => {
  it('uses a symmetric score that moves toward the less enthusiastic profile', () => {
    expect(fairBlendScore(0.8, 0.8)).toBe(0.8);
    expect(fairBlendScore(0.9, 0.3)).toBeLessThan(0.6);
    expect(fairBlendScore(0.9, 0.3)).toBe(fairBlendScore(0.3, 0.9));
    expect(fairBlendScore(1, 0)).toBe(0);
  });

  it('deduplicates and ranks only candidates recommended to both profiles', () => {
    expect(rankBlendCandidates([
      { id: 'mutual-strong', scoreA: 0.8, scoreB: 0.8 },
      { id: 'mutual-soft', scoreA: 0.9, scoreB: 0.2 },
      { id: 'one-sided', scoreA: 0.95, scoreB: 0 },
      { id: 'mutual-strong', scoreA: 0.8, scoreB: 0.75 },
    ]).map(item => item.id)).toEqual(['mutual-strong', 'mutual-soft']);
  });

  it('rejects invalid recommendation scores', () => {
    expect(() => fairBlendScore(1.1, 0.5)).toThrow(RangeError);
  });

  it('honors a veto and puts mutual yes votes before single yes votes', () => {
    const result = rankMovieNightVotes([
      { id: 'one-yes', voteA: 'yes' as const, voteB: null, rerank_score: 9 },
      { id: 'both-yes', voteA: 'yes' as const, voteB: 'yes' as const, rerank_score: 5 },
      { id: 'vetoed', voteA: 'maybe' as const, voteB: 'veto' as const, rerank_score: 10 },
      { id: 'unvoted', voteA: null, voteB: null, rerank_score: 8 },
    ]);
    expect(result.ranked.map(item => item.id)).toEqual(['both-yes', 'one-yes', 'unvoted']);
    expect(result.vetoed.map(item => item.id)).toEqual(['vetoed']);
  });
});
