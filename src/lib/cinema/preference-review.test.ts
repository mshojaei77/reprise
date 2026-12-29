import { describe, expect, it } from 'vitest';
import { initialPreferenceReview, personalPreferenceReview } from './preference-catalog';

describe('explicit taste preference review state', () => {
  it('offers personal defaults only before the person has reviewed them', () => {
    expect(initialPreferenceReview([], false, true)).toEqual(personalPreferenceReview);
    expect(initialPreferenceReview([], false, false)).toEqual([]);
  });

  it('keeps an intentional empty selection empty after it has been saved', () => {
    expect(initialPreferenceReview([], true, true)).toEqual([]);
  });

  it('preserves existing choices while opening the editor', () => {
    const saved = [{ dimension: 'genre' as const, value: 'Drama', state: 'less' as const }];
    expect(initialPreferenceReview(saved, true, true)).toEqual(saved);
  });
});
