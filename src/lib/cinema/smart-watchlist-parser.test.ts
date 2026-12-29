import { describe, expect, it } from 'vitest';
import { matchesSmartWatchlistSpec, parseSmartWatchlistPrompt, smartWatchlistSeedHint } from './smart-watchlist-parser';

const facets = {
  genres: ['Action', 'Adventure', 'Drama'],
  moods: ['Heroic', 'Dark'],
  themes: ['Revenge', 'Historical Warfare', 'Political Betrayal'],
};

describe('Smart Watchlist specifications', () => {
  it('parses only catalog-recognized conditions and keeps the prompt unseen by default', () => {
    expect(parseSmartWatchlistPrompt('Adventure movies with Revenge under 120 minutes before 2010', facets, null)).toEqual({
      version: 1, mode: 'smart', kind: 'movie', genres: ['Adventure'], moods: [], themes: ['Revenge'], storyIds: [],
      minutes: 120, beforeYear: 2010, afterYear: null, seedMediaId: null, coverMediaId: null, unseen: true,
    });
  });

  it('requires at least one supported condition instead of inventing a list', () => {
    expect(parseSmartWatchlistPrompt('Something amazing and emotional for a quiet night', facets, null)).toBeNull();
  });

  it('extracts an explicit related-title seed', () => {
    expect(smartWatchlistSeedHint('Movies similar to "Gladiator" without another Roman story')).toBe('Gladiator');
    expect(smartWatchlistSeedHint('Anime like Jujutsu Kaisen under 120 minutes')).toBe('Jujutsu Kaisen');
  });

  it('filters only against the structured local catalog attributes', () => {
    const spec = parseSmartWatchlistPrompt('Adventure movies with Revenge before 2010', facets, null);
    expect(spec).not.toBeNull();
    expect(matchesSmartWatchlistSpec({
      kind: 'movie', sourceType: null, language: 'en', genres: ['Adventure'], moods: [], themes: ['Revenge'], overview: null,
      directors: [], actors: [], runtimeMinutes: 100, releaseYear: 2005,
    }, spec!)).toBe(true);
    expect(matchesSmartWatchlistSpec({
      kind: 'series', sourceType: null, language: 'en', genres: ['Adventure'], moods: [], themes: ['Revenge'], overview: null,
      directors: [], actors: [], runtimeMinutes: 100, releaseYear: 2005,
    }, spec!)).toBe(false);
  });

  it('matches a generated Cinema Mix by its canonical story feature', () => {
    const spec = parseSmartWatchlistPrompt('Adventure movies before 2010', facets, null);
    expect(spec).not.toBeNull();
    expect(matchesSmartWatchlistSpec({
      kind: 'movie', sourceType: null, language: 'en', genres: ['Adventure'], moods: [], themes: ['Revenge'],
      overview: 'A warrior seeks revenge after betrayal.', directors: [], actors: [], runtimeMinutes: 100, releaseYear: 2005,
    }, { ...spec!, mode: 'story-mix', storyIds: ['revenge'] })).toBe(true);
  });
});
