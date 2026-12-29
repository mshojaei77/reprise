import { describe, expect, it } from 'vitest';
import { replayWindow, summarizeReplay } from './replay';

describe('Watchify Replay', () => {
  it('builds current and previous calendar windows across year boundaries', () => {
    const december = replayWindow('month', 2026, 12);
    expect(december.label).toBe('December 2026');
    expect(december.previousLabel).toBe('November 2026');
    expect(december.start.toISOString()).toBe('2026-12-01T00:00:00.000Z');
    expect(december.end.toISOString()).toBe('2027-01-01T00:00:00.000Z');

    const firstQuarter = replayWindow('quarter', 2026, 1);
    expect(firstQuarter.previousLabel).toBe('Q4 2025');
    expect(replayWindow('year', 2026, 1).previousLabel).toBe('2025');
  });

  it('summarizes dated viewing events and only reports supported taste movement', () => {
    const window = replayWindow('month', 2026, 2);
    const ratings = [
      { rating: 6, ratedAt: new Date('2026-01-03T00:00:00Z'), genres: ['Drama'] },
      { rating: 7, ratedAt: new Date('2026-01-07T00:00:00Z'), genres: ['Drama'] },
      { rating: 9, ratedAt: new Date('2026-02-02T00:00:00Z'), genres: ['Drama'] },
      { rating: 9, ratedAt: new Date('2026-02-04T00:00:00Z'), genres: ['Drama'] },
      { rating: 10, ratedAt: new Date('2026-02-05T00:00:00Z'), genres: ['Comedy'] },
    ];
    const summary = summarizeReplay(window, ratings, [
      { kind: 'watch_completed', occurredAt: new Date('2026-02-03T00:00:00Z') },
      { kind: 'rewatch_completed', occurredAt: new Date('2026-02-04T00:00:00Z') },
      { kind: 'watch_completed', occurredAt: new Date('2026-03-01T00:00:00Z') },
    ]);
    expect(summary.watchEvents).toBe(2);
    expect(summary.rewatches).toBe(1);
    expect(summary.ratingCount).toBe(3);
    expect(summary.average).toBe('9.3');
    expect(summary.topGenre).toBe('Drama');
    expect(summary.evolution).toEqual([{ genre: 'Drama', currentAverage: 9, previousAverage: 6.5,
      currentCount: 2, previousCount: 2, change: 2.5 }]);
  });

  it('rejects invalid period selections', () => {
    expect(() => replayWindow('month', 2026, 13)).toThrow(RangeError);
    expect(() => replayWindow('quarter', 2026, 0)).toThrow(RangeError);
  });
});
