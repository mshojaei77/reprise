import { describe, expect, it } from 'vitest';
import { assertValidInteractionMutation } from './interaction-invariants';

const state = (rating: number | null, viewingStatus: 'started' | 'paused' | 'finished' | 'abandoned' | null = null) => ({
  rating, viewingStatus,
});

describe('persisted interaction invariants', () => {
  it('requires a personal rating for Finished state but retains unrated viewing history', () => {
    expect(() => assertValidInteractionMutation('movie', state(null), state(null), ['watch_completed']))
      .not.toThrow();
    expect(() => assertValidInteractionMutation('series', state(null), state(null, 'finished'), ['watch_date_unknown']))
      .toThrow(/personal rating/i);
    expect(() => assertValidInteractionMutation('movie', state(null), state(8), ['rating_submitted', 'watch_completed']))
      .not.toThrow();
  });

  it('accepts an imported personal rating as the required rating without inventing another', () => {
    expect(() => assertValidInteractionMutation('series', state(7), state(7, 'finished'), ['watch_date_unknown']))
      .not.toThrow();
  });

  it('requires a 1–4 rating for a dropped series and leaves watching or maybe-later optional', () => {
    expect(() => assertValidInteractionMutation('series', state(null), state(null, 'abandoned'), ['watch_abandoned']))
      .toThrow(/1.*4/);
    expect(() => assertValidInteractionMutation('series', state(5), state(5, 'abandoned'), ['watch_abandoned']))
      .toThrow(/1.*4/);
    expect(() => assertValidInteractionMutation('series', state(null), state(null, 'started'), ['watch_started']))
      .not.toThrow();
    expect(() => assertValidInteractionMutation('series', state(null), state(null), ['watchlist_added']))
      .not.toThrow();
  });

  it('accepts pause as a neutral series state and rejects it for other media', () => {
    expect(() => assertValidInteractionMutation('series', state(null), state(null, 'paused'), ['watch_paused']))
      .not.toThrow();
    expect(() => assertValidInteractionMutation('movie', state(null), state(null, 'paused'), ['watch_paused']))
      .toThrow(/series/i);
  });

  it('rejects new episode-by-episode progress and season-level viewing state', () => {
    expect(() => assertValidInteractionMutation('episode', state(null), state(null), ['episode_completed']))
      .toThrow(/episode-by-episode/i);
    expect(() => assertValidInteractionMutation('series', state(null), state(null), ['episode_completed']))
      .toThrow(/episode-by-episode/i);
    expect(() => assertValidInteractionMutation('episode', state(null), state(null), ['watch_completed']))
      .toThrow(/as a whole/i);
  });

  it('requires the dropped classification to be removed atomically when its rating rises above 4', () => {
    expect(() => assertValidInteractionMutation(
      'series',
      state(3, 'abandoned'),
      state(8, 'abandoned'),
      ['rating_updated'],
    )).toThrow(/1.*4/);
    expect(() => assertValidInteractionMutation(
      'series',
      state(3, 'abandoned'),
      state(8, null),
      ['watch_status_removed', 'rating_updated'],
    )).not.toThrow();
  });

  it('preserves a finished classification when its independent rating is removed', () => {
    expect(() => assertValidInteractionMutation('movie', state(8, 'finished'), state(null), ['rating_removed']))
      .not.toThrow();
  });

  it('requires explicit dropped-state removal when a series rating is deleted', () => {
    expect(() => assertValidInteractionMutation('series', state(3, 'abandoned'), state(null, 'abandoned'), ['rating_removed']))
      .toThrow(/dropped/i);
    expect(() => assertValidInteractionMutation(
      'series', state(3, 'abandoned'), state(null), ['watch_status_removed', 'rating_removed'],
    )).not.toThrow();
  });
});
