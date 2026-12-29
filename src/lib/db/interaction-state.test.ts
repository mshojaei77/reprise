import { describe, expect, it } from 'vitest';
import { projectInteractions } from './interaction-state';

type Event = Parameters<typeof projectInteractions>[0][number];

function event(id: string, kind: Event['kind'], values: Partial<Event> = {}): Event {
  return { id, kind, occurredAt: new Date('2026-01-01'), source: 'test', context: {}, revertsEventId: null, ...values };
}

describe('interaction projection', () => {
  it('counts completed viewings independently of intent, starts, and exposure', () => {
    const later = new Date('2026-06-01');
    const state = projectInteractions([
      event('first', 'watch_completed'),
      event('intent', 'rewatch_intent_submitted'),
      event('start', 'rewatch_started'),
      event('seen-card', 'recommendation_impression'),
      event('repeat', 'rewatch_completed', { occurredAt: later }),
      event('import', 'watch_completed'),
    ]);

    expect(state).toMatchObject({
      watchCount: 3, rewatchCount: 1, wantsToRewatch: true,
      notInterested: false, lastWatchedAt: later,
    });
  });

  it('replays the earlier rating and viewing count after undo', () => {
    const state = projectInteractions([
      event('rating', 'rating_submitted', { context: { rating: 7 } }),
      event('edit', 'rating_updated', { context: { rating: 9 } }),
      event('repeat', 'rewatch_completed'),
      event('undo-edit', 'interaction_reverted', { revertsEventId: 'edit' }),
      event('undo-repeat', 'interaction_reverted', { revertsEventId: 'repeat' }),
    ]);

    expect(state).toMatchObject({ rating: 7, ratedAt: new Date('2026-01-01'), ratingSource: 'test',
      watchCount: 0, rewatchCount: 0, lastWatchedAt: null });
  });

  it('keeps later viewing status and the title rating when an older diary entry is edited', () => {
    const newDate = new Date('2026-02-01');
    const state = projectInteractions([
      event('view', 'watch_completed'),
      event('rating', 'rating_submitted', { context: { rating: 8 } }),
      event('started', 'rewatch_started'),
      event('undo', 'interaction_reverted', { revertsEventId: 'view' }),
      event('replacement', 'watch_completed', {
        occurredAt: newDate, context: { replacesViewingEventId: 'view', rating: 5, note: 'Edited diary note' },
      }),
    ]);

    expect(state).toMatchObject({ viewingStatus: 'started', rating: 8, watchCount: 1, rewatchCount: 0, lastWatchedAt: newDate });
  });

  it('records an imported rating date without creating any viewing signal', () => {
    const ratedAt = new Date('2025-11-03T00:00:00.000Z');
    const state = projectInteractions([
      event('imdb-rating', 'rating_submitted', {
        occurredAt: ratedAt, source: 'imdb-import', context: { rating: 9, ratingDate: '2025-11-03' },
      }),
    ]);

    expect(state).toMatchObject({
      rating: 9,
      ratedAt,
      ratingSource: 'imdb-import',
      favorite: false,
      liked: false,
      wantsToRewatch: false,
      wouldRecommend: false,
      watchCount: 0,
      rewatchCount: 0,
      lastWatchedAt: null,
    });
  });

  it('keeps an explicitly confirmed historical viewing separate from its unknown viewing date', () => {
    const confirmedAt = new Date('2026-12-28T12:00:00.000Z');
    const state = projectInteractions([
      event('rating', 'rating_submitted', {
        occurredAt: new Date('2025-11-03T00:00:00.000Z'),
        source: 'imdb-import',
        context: { rating: 9, ratingDate: '2025-11-03' },
      }),
      event('history-confirmation', 'watch_date_unknown', {
        occurredAt: confirmedAt,
        source: 'history-import-confirmation',
        context: { viewingDateKnown: false },
      }),
    ]);

    expect(state).toMatchObject({
      rating: 9,
      watchCount: 1,
      rewatchCount: 0,
      unknownDateWatchCount: 1,
      lastWatchedAt: null,
    });
  });

  it('removes an unknown-date viewing from the projection when it is reverted', () => {
    const state = projectInteractions([
      event('history-confirmation', 'watch_date_unknown'),
      event('undo', 'interaction_reverted', { revertsEventId: 'history-confirmation' }),
    ]);

    expect(state).toMatchObject({
      watchCount: 0,
      rewatchCount: 0,
      unknownDateWatchCount: 0,
      lastWatchedAt: null,
    });
  });
});

describe('taste-signal exclusions', () => {
  it('defaults to learning from a title', () => {
    expect(projectInteractions([]).tasteExcluded).toBe(false);
  });

  it('keeps a rating while excluding and restoring its taste signal', () => {
    const state = projectInteractions([
      event('rating', 'rating_submitted', { context: { rating: 9 } }),
      event('exclude', 'taste_signal_excluded'),
    ]);
    expect(state).toMatchObject({ rating: 9, tasteExcluded: true });
    expect(projectInteractions([
      event('exclude', 'taste_signal_excluded'),
      event('include', 'taste_signal_included'),
    ]).tasteExcluded).toBe(false);
  });

  it('undoes an exclusion through the interaction ledger', () => {
    expect(projectInteractions([
      event('exclude', 'taste_signal_excluded'),
      event('undo', 'interaction_reverted', { revertsEventId: 'exclude' }),
    ]).tasteExcluded).toBe(false);
  });

  it('stores a temporary snooze and clears it without changing durable taste', () => {
    const until = '2026-02-01T00:00:00.000Z';
    expect(projectInteractions([
      event('snooze', 'recommendation_snoozed', { context: { until } }),
    ]).snoozedUntil).toEqual(new Date(until));
    expect(projectInteractions([
      event('snooze', 'recommendation_snoozed', { context: { until } }),
      event('clear', 'recommendation_snooze_cleared'),
    ]).snoozedUntil).toBeNull();
  });
});
