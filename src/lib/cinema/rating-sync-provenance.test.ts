import { describe, expect, it } from 'vitest';
import { ratingSyncProvenance } from './rating-sync-provenance';

describe('ratingSyncProvenance', () => {
  it('uses the active rating origin and update timestamp', () => {
    const changedAt = new Date('2026-03-15T12:00:00Z');
    expect(ratingSyncProvenance({
      currentRating: 8,
      currentSource: 'cinema',
      currentUpdatedAt: changedAt,
      latestRatingEventSource: 'rating-import',
      latestRatingEventAt: new Date('2026-03-14T12:00:00Z'),
    })).toEqual({ source: 'cinema', changedAt });
  });

  it('keeps the removal origin and time after current rating fields are cleared', () => {
    const removedAt = new Date('2026-03-15T12:00:00Z');
    expect(ratingSyncProvenance({
      currentRating: null,
      currentSource: null,
      currentUpdatedAt: null,
      latestRatingEventSource: 'imdb-import',
      latestRatingEventAt: removedAt,
    })).toEqual({ source: 'imdb-import', changedAt: removedAt });
  });
});
