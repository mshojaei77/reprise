import { describe, expect, it } from 'vitest';
import { matchesRadioSeed, validRadioSeedType } from './radio-seeds';

describe('Cinema Radio seeds', () => {
  it('matches local creator, genre and theme fields without substring guesses', () => {
    const title = { actors: ['Sam Lee'], directors: ['Dana Rae'], genres: ['Mystery'], themes: ['Found family'] };
    expect(matchesRadioSeed(title, 'actor', 'sam lee')).toBe(true);
    expect(matchesRadioSeed(title, 'director', 'Dana Rae')).toBe(true);
    expect(matchesRadioSeed(title, 'genre', 'mystery')).toBe(true);
    expect(matchesRadioSeed(title, 'theme', 'found family')).toBe(true);
    expect(matchesRadioSeed(title, 'actor', 'Sam')).toBe(false);
  });

  it('matches writer, studio and collection from provider relationship data only', () => {
    const title = { providerPayload: {
      crewCredits: [{ name: 'A. Writer', job: 'Screenplay' }, { name: 'Director', job: 'Director' }],
      productionCompanies: [{ name: 'Northstar Films' }], collection: { name: 'Skyline Saga' },
    } };
    expect(matchesRadioSeed(title, 'writer', 'a. writer')).toBe(true);
    expect(matchesRadioSeed(title, 'studio', 'Northstar Films')).toBe(true);
    expect(matchesRadioSeed(title, 'collection', 'Skyline Saga')).toBe(true);
    expect(matchesRadioSeed(title, 'writer', 'Director')).toBe(false);
  });

  it('keeps unknown seed types on the safe title default', () => {
    expect(validRadioSeedType('writer')).toBe('writer');
    expect(validRadioSeedType('arbitrary')).toBe('title');
  });
});
