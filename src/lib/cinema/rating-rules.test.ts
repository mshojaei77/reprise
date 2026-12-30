import { describe, expect, it } from 'vitest';
import {
  HIGH_RATED_THRESHOLD,
  isHighRated,
  parsePersonalRating,
  positiveRatingWeight,
  ratingRequirement,
} from './rating-rules';

describe('personal rating rules', () => {
  it('accepts finite fractional ratings from 1 through 10', () => {
    expect(parsePersonalRating('6.9')).toBe(6.9);
    expect(parsePersonalRating('7.25')).toBe(7.25);
    expect(parsePersonalRating('0')).toBeNull();
    expect(parsePersonalRating('10.1')).toBeNull();
    expect(parsePersonalRating('NaN')).toBeNull();
  });

  it('uses the strict approved high-rating threshold', () => {
    expect(HIGH_RATED_THRESHOLD).toBe(6.9);
    expect(isHighRated(6.9)).toBe(false);
    expect(isHighRated(6.91)).toBe(true);
    expect(isHighRated(7)).toBe(true);
    expect(positiveRatingWeight(6.91)).toBe(1);
  });

  it('weights positive rating evidence from 7 to 10 without counting lower scores positively', () => {
    expect(positiveRatingWeight(6.9)).toBe(0);
    expect(positiveRatingWeight(7)).toBe(1);
    expect(positiveRatingWeight(8)).toBe(1.1);
    expect(positiveRatingWeight(9)).toBe(1.2);
    expect(positiveRatingWeight(10)).toBeCloseTo(1.3, 12);
  });

  it('requires an overall series score for completion and a 1–4 score for dropping', () => {
    expect(ratingRequirement('movie', 'watched')).toBe('required');
    expect(ratingRequirement('series', 'finished')).toBe('required');
    expect(ratingRequirement('series', 'dropped')).toBe('low-1-4');
    expect(ratingRequirement('series', 'watching')).toBeNull();
    expect(ratingRequirement('series', 'maybe-later')).toBeNull();
  });
});
