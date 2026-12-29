import { describe, expect, it } from 'vitest';
import { genreRatingProfile, ratingDistribution, ratingFeatureProfile, ratingTimeline } from './rating-analysis';

function rated(rating: number | null, genres: string[], ratedAt: string | null) {
  return {
    genres,
    ratedAt: ratedAt ? new Date(`${ratedAt}T00:00:00.000Z`) : null,
    rating,
  };
}

describe('IMDb rating analysis', () => {
  it('counts frequency separately from average rating and reports sample size', () => {
    const titles = [
      rated(10, ['Adventure', 'Drama'], '2026-01-03'),
      rated(9, ['Adventure'], '2026-02-04'),
      rated(8, ['Adventure'], '2026-03-05'),
      rated(2, ['Drama'], '2026-04-06'),
      rated(null, ['Comedy'], null),
    ];

    expect(genreRatingProfile(titles, 3)).toEqual([
      { genre: 'Adventure', count: 3, average: 9, high: 3, low: 0 },
    ]);
  });

  it('includes all ten rating buckets and ignores unrated records', () => {
    expect(ratingDistribution([rated(10, [], null), rated(1, [], null), rated(null, [], null)]))
      .toEqual(Array.from({ length: 10 }, (_, index) => [`${index + 1}`, [1, 10].includes(index + 1) ? 1 : 0]));
  });

  it('shrinks small feature samples toward the user baseline and keeps low-rating evidence separate', () => {
    const titles = [
      { rating: 10, features: ['Science Fiction'] },
      { rating: 9, features: ['Science Fiction'] },
      { rating: 8, features: ['Science Fiction'] },
      { rating: 1, features: ['Comedy'] },
      { rating: 2, features: ['Comedy'] },
      { rating: 10, features: [] },
    ];
    const profile = ratingFeatureProfile(titles, 2, 3);

    expect(profile.find(item => item.feature === 'Science Fiction')).toMatchObject({
      count: 3, average: 9, affinity: 1.17, high: 3, low: 0,
    });
    expect(profile.find(item => item.feature === 'Comedy')).toMatchObject({
      count: 2, average: 1.5, affinity: -2.07, high: 0, low: 2,
    });
  });

  it('omits provider placeholder labels from feature evidence', () => {
    const titles = [
      { rating: 10, features: ['N/A', ' Mystery '] },
      { rating: 8, features: ['N/A', 'Mystery'] },
      { rating: 2, features: ['N/A'] },
    ];

    expect(ratingFeatureProfile(titles, 2, 0).map(item => item.feature)).toEqual(['Mystery']);
  });

  it('builds monthly rating evidence only from rating dates', () => {
    expect(ratingTimeline([
      rated(8, [], '2026-01-03'),
      rated(10, [], '2026-01-28'),
      rated(4, [], '2026-02-02'),
      rated(9, [], null),
    ], 'all', new Date('2026-02-15T00:00:00.000Z'))).toEqual([
      { month: '2026-01', count: 2, average: 9 },
      { month: '2026-02', count: 1, average: 4 },
    ]);
  });

  it('fills zero-rating months and leaves their average unavailable', () => {
    expect(ratingTimeline([
      rated(8, [], '2026-01-03'),
      rated(10, [], '2026-03-28'),
    ], 'all', new Date('2026-05-15T00:00:00.000Z'))).toEqual([
      { month: '2026-01', count: 1, average: 8 },
      { month: '2026-02', count: 0, average: null },
      { month: '2026-03', count: 1, average: 10 },
      { month: '2026-04', count: 0, average: null },
      { month: '2026-05', count: 0, average: null },
    ]);
  });

  it('anchors rolling rating ranges to the selected current month', () => {
    const timeline = ratingTimeline(
      [rated(7, [], '2025-01-01'), rated(9, [], '2026-12-01')],
      '12m',
      new Date('2026-12-15T00:00:00.000Z'),
    );

    expect(timeline).toHaveLength(12);
    expect(timeline[0]).toEqual({ month: '2026-01', count: 0, average: null });
    expect(timeline.at(-1)).toEqual({ month: '2026-12', count: 1, average: 9 });
  });
});
