import { describe, expect, it } from 'vitest';
import { titleFeatureFeedbackOptions } from './feature-feedback';

describe('title-grounded feature feedback', () => {
  it('uses only distinct attributes present on the title', () => {
    expect(titleFeatureFeedbackOptions({
      genres: ['Adventure', 'Adventure'], themes: ['Myth'], directors: ['A Director'], actors: ['A Director'],
      kind: 'movie', language: 'en', releaseYear: 2001,
    })).toEqual([
      { dimension: 'genre', value: 'Adventure' },
      { dimension: 'theme', value: 'Myth' },
      { dimension: 'creator', value: 'A Director' },
      { dimension: 'mediaType', value: 'movie' },
      { dimension: 'language', value: 'en' },
      { dimension: 'era', value: '2000s' },
    ]);
  });

  it('ignores placeholders and values that cannot be stored', () => {
    expect(titleFeatureFeedbackOptions({
      genres: ['N/A'], themes: ['  '], directors: ['Unknown'], actors: ['A'.repeat(121)],
      kind: 'episode', language: null, releaseYear: null,
    })).toEqual([]);
  });
});
