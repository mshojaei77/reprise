import { describe, expect, it } from 'vitest';
import { rerankDiverseCandidates, type DiverseCandidate } from './recommendation-ranking';

const item = (id: string, score: number, groupId: string | null, features: string[]): DiverseCandidate => ({
  id, score, groupId, features, sources: ['semantic'],
});

describe('diversity-aware recommendation ranking', () => {
  it('limits franchise concentration and trades small relevance gaps for broader coverage', () => {
    const ranked = rerankDiverseCandidates([
      item('franchise-a', 0.95, 'franchise', ['fantasy', 'adventure']),
      item('franchise-b', 0.93, 'franchise', ['fantasy', 'adventure']),
      item('independent-a', 0.88, null, ['war', 'history']),
      item('anime-a', 0.86, null, ['animation', 'action', 'fantasy']),
      item('franchise-c', 0.82, 'franchise', ['fantasy', 'adventure']),
      item('crime-a', 0.79, null, ['crime', 'thriller']),
    ], { limit: 4, maxPerGroup: 1, diversity: 0.2 });

    expect(ranked.map(entry => entry.id)).toEqual(['franchise-a', 'independent-a', 'anime-a', 'crime-a']);
    expect(ranked.filter(entry => entry.groupId === 'franchise')).toHaveLength(1);
  });

  it('deduplicates identities and rejects invalid ranking controls', () => {
    const ranked = rerankDiverseCandidates([
      item('same', 0.7, null, ['crime']),
      item('same', 0.8, null, ['crime']),
    ], { limit: 3, maxPerGroup: 1, diversity: 0 });

    expect(ranked.map(entry => entry.score)).toEqual([0.8]);
    expect(() => rerankDiverseCandidates([], { limit: 1, maxPerGroup: 0, diversity: 0 })).toThrow();
  });
});
