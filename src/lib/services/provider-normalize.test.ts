import { describe, expect, it } from 'vitest';
import {
  parseProviderDate,
  parseProviderRating,
  parseProviderRuntime,
  parseProviderScore,
  parseProviderVotes,
  parseReleaseYear,
} from './provider-normalize';

describe('provider metadata normalization', () => {
  it('parses OMDb numeric metadata without conflating unknown values with zero', () => {
    expect(parseProviderRating('8.7')).toBe(8.7);
    expect(parseProviderRating('N/A')).toBeNull();
    expect(parseProviderRating('11')).toBeNull();
    expect(parseProviderVotes('1,234,567')).toBe(1_234_567);
    expect(parseProviderVotes('N/A')).toBeNull();
    expect(parseProviderRuntime('123 min')).toBe(123);
    expect(parseProviderRuntime('N/A')).toBeNull();
    expect(parseProviderScore('92')).toBe(92);
    expect(parseProviderScore('101')).toBeNull();
  });

  it('preserves date precision and does not invent a day for partial years', () => {
    expect(parseProviderDate('17 Dec 2024')).toBe('2024-12-17');
    expect(parseProviderDate('2024-02-30')).toBeNull();
    expect(parseProviderDate('2024')).toBeNull();
    expect(parseReleaseYear('2021–2023')).toBe(2021);
    expect(parseReleaseYear('N/A')).toBeNull();
  });
});
