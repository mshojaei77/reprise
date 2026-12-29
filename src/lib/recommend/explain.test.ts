import { describe, expect, it } from 'vitest';
import { shortReason } from './explain';

describe('short recommendation reasons', () => {
  it('uses the strongest rated title as concrete evidence', () => {
    expect(shortReason({ seedTitle: 'Inception', seedRating: 9, dominantFeature: 'genre:Action' }))
      .toBe('Because you rated “Inception” 9/10');
  });

  it('names a matching director, genre, or story feature', () => {
    expect(shortReason({ dominantFeature: 'creator:Guy Ritchie', candidateDirectors: ['Guy Ritchie'] }))
      .toBe('More from Guy Ritchie');
    expect(shortReason({ dominantFeature: 'genre:Thriller' })).toBe('Matches your Thriller streak');
    expect(shortReason({ dominantFeature: 'theme:Revenge' })).toBe('Matches your Revenge stories');
  });

  it('labels an anime pick as a different lane only when ratings support anime', () => {
    expect(shortReason({ candidateLanguage: 'ja', candidateGenres: ['Animation'], positiveFeatures: ['subgenre:anime'], dominantFeature: 'theme:Tragedy' }))
      .toBe('Different lane: anime appears in your positive ratings');
    expect(shortReason({ candidateLanguage: 'ja', candidateGenres: ['Animation'] }))
      .toBe('Picked from your taste profile');
  });
});
