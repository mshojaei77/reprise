import { describe, expect, it } from 'vitest';
import { eligibleRecommendations } from './recommendation-read-model';

describe('recommendation read-model eligibility', () => {
  it('immediately excludes watched, dismissed, and otherwise ineligible titles from stale snapshots', () => {
    const snapshot = [{ id: 'eligible' }, { id: 'watched' }, { id: 'dismissed' }, { id: 'saved' }];
    const liveIneligible = new Set(['watched', 'dismissed', 'saved']);

    expect(eligibleRecommendations(snapshot, liveIneligible)).toEqual([{ id: 'eligible' }]);
  });

  it('preserves ranking order while filling past ineligible snapshot entries', () => {
    const snapshot = [{ id: 'first' }, { id: 'now-watched' }, { id: 'third' }];

    expect(eligibleRecommendations(snapshot, new Set(['now-watched'])).map(item => item.id))
      .toEqual(['first', 'third']);
  });
});
