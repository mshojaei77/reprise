import { describe, expect, it } from 'vitest';
import { projectInteractions } from './interaction-state';

type Event = Parameters<typeof projectInteractions>[0][number];

function event(id: string, kind: Event['kind'], values: Partial<Event> = {}): Event {
  return {
    id, kind, occurredAt: new Date('2026-01-01'), recordedAt: new Date('2026-01-01T12:00:00Z'),
    source: 'test', context: {}, revertsEventId: null, ...values,
  };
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
      watchCount: 0, rewatchCount: 0, lastWatchedAt: null, ratingRevision: 2 });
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
      ratingRevision: 1,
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

  it('keeps the original rating date while recording a later revision timestamp', () => {
    const originalDate = new Date('2025-11-03T00:00:00.000Z');
    const revisedAt = new Date('2026-12-30T12:45:00.000Z');
    const state = projectInteractions([
      event('imdb-rating', 'rating_submitted', {
        occurredAt: originalDate, recordedAt: new Date('2026-01-01T00:00:00Z'), source: 'imdb-import',
        context: { rating: 9, ratingDate: '2025-11-03' },
      }),
      event('local-edit', 'rating_updated', {
        occurredAt: revisedAt, recordedAt: revisedAt, source: 'cinema',
        context: { rating: 4, previousRating: 9 },
      }),
    ]);

    expect(state).toMatchObject({
      rating: 4,
      ratedAt: originalDate,
      ratingSource: 'cinema',
      ratingUpdatedAt: revisedAt,
      watchCount: 0,
    });
  });

  it('updates the visible rating date only for a deliberate imported-source resolution', () => {
    const newImportDate = new Date('2026-03-15T00:00:00.000Z');
    const state = projectInteractions([
      event('initial', 'rating_submitted', {
        occurredAt: new Date('2025-11-03T00:00:00.000Z'),
        source: 'imdb-import',
        context: { rating: 9, ratingDate: '2025-11-03' },
      }),
      event('resolved-import', 'rating_updated', {
        occurredAt: new Date('2026-12-30T00:00:00.000Z'),
        recordedAt: new Date('2026-12-30T00:00:00.000Z'),
        source: 'imdb-import-resolution',
        context: { rating: 8, ratingDate: '2026-03-15', replaceRatingDate: true },
      }),
    ]);

    expect(state).toMatchObject({
      rating: 8,
      ratedAt: newImportDate,
      ratingSource: 'imdb-import-resolution',
    });
  });

  it('ignores legacy invalid rating events rather than projecting them as personal ratings', () => {
    const state = projectInteractions([
      event('legacy-zero', 'rating_submitted', { context: { rating: 0 } }),
    ]);

    expect(state.rating).toBeNull();
    expect(state.ratingUpdatedAt).toBeNull();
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

  it('preserves an unrated viewing event without showing Finished state', () => {
    const state = projectInteractions([
      event('legacy-view', 'watch_completed'),
    ]);

    expect(state).toMatchObject({
      viewingStatus: null,
      watchCount: 1,
      lastWatchedAt: new Date('2026-01-01'),
    });
  });

  it('clears Finished state when its rating is removed without deleting viewing history', () => {
    const state = projectInteractions([
      event('rating', 'rating_submitted', { context: { rating: 8 } }),
      event('view', 'watch_completed'),
      event('rating-removal', 'rating_removed'),
    ]);
    expect(state).toMatchObject({ viewingStatus: null, rating: null, watchCount: 1 });
  });

  it('restores a prior confirmed completion when a valid rating is supplied later', () => {
    const state = projectInteractions([
      event('legacy-view', 'watch_completed'),
      event('later-rating', 'rating_submitted', { context: { rating: 8 } }),
    ]);

    expect(state).toMatchObject({ viewingStatus: 'finished', rating: 8, watchCount: 1 });
  });

  it('removes only the current watched classification while preserving its historical view count', () => {
    const state = projectInteractions([
      event('rating', 'rating_submitted', { context: { rating: 8 } }),
      event('view', 'watch_completed'),
      event('unclassify', 'watch_status_removed'),
    ]);

    expect(state).toMatchObject({ viewingStatus: null, rating: 8, watchCount: 1 });
  });

  it('stores a paused series as neutral viewing state without adding it to the watchlist', () => {
    const state = projectInteractions([event('pause', 'watch_paused', { source: 'cinema' })]);
    expect(state).toMatchObject({ viewingStatus: 'paused', watchlisted: false, rating: null, watchCount: 0 });
  });

  it('resumes a paused series when a later started event is recorded', () => {
    const state = projectInteractions([event('pause', 'watch_paused'), event('resume', 'watch_started')]);
    expect(state.viewingStatus).toBe('started');
  });

  it('records an episode without finishing its parent series or requiring a rating', () => {
    const watchedAt = new Date('2026-03-15T12:00:00Z');
    const state = projectInteractions([event('episode', 'episode_completed', {
      occurredAt: watchedAt, context: { viewingDateKnown: true },
    })]);
    expect(state).toMatchObject({ watchCount: 1, viewingStatus: null, rating: null, lastWatchedAt: watchedAt });
  });

  it('keeps logged episode history without inventing a viewing date', () => {
    const loggedAt = new Date('2026-03-15T12:00:00Z');
    const state = projectInteractions([event('episode', 'episode_completed', {
      occurredAt: loggedAt, context: { viewingDateKnown: false },
    })]);
    expect(state).toMatchObject({ watchCount: 1, unknownDateWatchCount: 1, lastWatchedAt: null });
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
