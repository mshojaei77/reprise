import { describe, expect, it } from 'vitest';
import { awardTextMatches, parseAwardText, searchAwards } from './award-search';

describe('award search', () => {
  it('parses OMDb award text and matches Oscar aliases without regex input', () => {
    const awards = parseAwardText('Won 2 Oscars. 18 wins & 42 nominations total.', 2001);

    expect(awards).toEqual([{
      name: 'Awards reported by OMDb',
      category: 'Won 2 Oscars. 18 wins & 42 nominations total.',
      year: 2001,
      result: 'won',
    }]);
    expect(awardTextMatches('Academy Award', awards)).toBe(true);
    expect(awardTextMatches('[', awards)).toBe(false);
  });

  it('ignores empty award metadata and ranks matching candidates deterministically', async () => {
    const candidates = [
      { id: 2, mediaType: 'movie' as const, title: 'B', voteAverage: 8.5 },
      { id: 1, mediaType: 'movie' as const, title: 'A', voteAverage: 8.5 },
    ];
    const results = await searchAwards('Oscar', candidates, async (candidate) =>
      candidate.id === 1 ? 'Won 1 Oscar.' : 'N/A',
    );

    expect(results.map((result) => result.candidate.id)).toEqual([1]);
    expect(parseAwardText('N/A')).toEqual([]);
  });
});
