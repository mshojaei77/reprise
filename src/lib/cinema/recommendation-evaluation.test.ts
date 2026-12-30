import { describe, expect, it } from 'vitest';
import { evaluateHeldoutRatings, chronologicalHoldout, groupedChronologicalHoldout } from './recommendation-evaluation';
import type { DatedTasteEvidence } from './recommendation-evaluation';

const row = (mediaId: string, rating: number, ratedAt: string, extra: Partial<DatedTasteEvidence> = {}): DatedTasteEvidence => ({
  mediaId, title: mediaId, rating, ratedAt, genres: [], ...extra,
});

describe('personal recommendation evaluation', () => {
  it('keeps grouped series and franchises out of both sides of the holdout', () => {
    const items = [
      row('series-a', 8, '2020-01-01T00:00:00Z', { parentSeriesId: 'series-a' }),
      row('episode-a', 10, '2020-02-01T00:00:00Z', { parentSeriesId: 'series-a' }),
      row('movie-a', 8, '2020-03-01T00:00:00Z'),
      row('movie-b', 9, '2020-04-01T00:00:00Z'),
      row('movie-c', 10, '2020-05-01T00:00:00Z'),
      row('movie-d', 8, '2020-06-01T00:00:00Z'),
    ];
    const split = groupedChronologicalHoldout(items);
    const trainingGroups = new Set(split.training.map(item => item.parentSeriesId ?? item.mediaId));

    expect(split.holdout.some(item => trainingGroups.has(item.parentSeriesId ?? item.mediaId))).toBe(false);
  });

  it('uses only earlier ratings for chronological training and reports held-out ranking metrics', () => {
    const items = [
      row('adventure-1', 8, '2020-01-01T00:00:00Z', { genres: ['Adventure'] }),
      row('adventure-2', 9, '2020-02-01T00:00:00Z', { genres: ['Adventure'] }),
      row('crime-1', 3, '2020-03-01T00:00:00Z', { genres: ['Crime'] }),
      row('adventure-3', 8, '2020-04-01T00:00:00Z', { genres: ['Adventure'] }),
      row('crime-2', 2, '2020-05-01T00:00:00Z', { genres: ['Crime'] }),
    ];
    const split = chronologicalHoldout(items, 0.4);
    const report = evaluateHeldoutRatings(split.training, split.holdout);

    expect(split.training.every(item => new Date(item.ratedAt).getTime() < new Date(split.holdout[0].ratedAt).getTime())).toBe(true);
    expect(report.quantityFirst.map(item => item.alpha)).toEqual([0, 0.05, 0.1, 0.15, 0.2]);
    expect(report.quantityFirst.every(item => item.metrics.candidates === split.holdout.length)).toBe(true);
    expect(report.communityRelative.map(item => item.adjustment)).toEqual([0, 0.05, 0.1, 0.15, 0.2]);
    expect(report.communityRelative.every(item => item.metrics.candidates === split.holdout.length)).toBe(true);
    expect(report.legacyRatingIntensity.candidates).toBe(split.holdout.length);
  });
});
