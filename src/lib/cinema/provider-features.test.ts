import { describe, expect, it } from 'vitest';
import { providerFeatureAssignments } from './provider-features';
import { buildTasteProfile } from './taste-model';

describe('provider-backed cinematic feature assignments', () => {
  it('keeps provider provenance while counting duplicated genre metadata once per title', () => {
    const assignments = providerFeatureAssignments('media-1', {
      tmdbId: 55,
      genres: ['Drama'],
      themes: ['revenge'],
      networks: ['Example Network'],
      productionCountries: ['Japan'],
      productionCompanies: [{ name: 'Example Studio' }],
      crewCredits: [{ name: 'Writer One', job: 'Screenplay' }],
      castCredits: [{ name: 'Actor One', character: 'Detective' }],
      collection: { name: 'Example Saga' },
    }, null, {
      tvmazeId: 20,
      genres: ['Drama'],
      network: 'Example Network',
    });
    const profile = buildTasteProfile([{
      mediaId: 'media-1', rating: 9, genres: ['Drama'],
      featureAssignments: assignments,
    }]);
    const drama = profile.features.find(item => item.dimension === 'genre' && item.value === 'Drama')!;

    expect(drama.positiveCount).toBe(1);
    expect(drama.weightedPositiveSupport).toBe(1.2);
    expect(new Set(drama.sourceEvidence.map(item => item.sourceProvider))).toEqual(new Set(['tmdb', 'tvmaze']));
    expect(drama.sourceEvidence.every(item => item.canonicalMediaId === 'media-1' &&
      item.featureId === 'genre:drama' && item.featureSchemaVersion === 'cinema-features-v2')).toBe(true);
    expect(drama.sourceEvidence.every(item => item.sourceField && item.sourceReference &&
      item.confidence > 0 && item.relevanceStrength === null && item.extractionMethod === 'provider')).toBe(true);
  });

  it('extracts distinct creative, studio, network, franchise and character features', () => {
    const features = providerFeatureAssignments('media-2', {
      tmdbId: 77,
      productionCompanies: [{ name: 'Example Studio' }],
      networks: ['Example Network'],
      productionCountries: ['Japan'],
      crewCredits: [{ name: 'Writer Two', job: 'Story' }],
      castCredits: [{ character: 'Detective' }],
      collection: { name: 'Example Saga' },
    }, null, null);

    expect(features).toEqual(expect.arrayContaining([
      expect.objectContaining({ dimension: 'writer', value: 'Writer Two' }),
      expect.objectContaining({ dimension: 'studio', value: 'Example Studio' }),
      expect.objectContaining({ dimension: 'network', value: 'Example Network' }),
      expect.objectContaining({ dimension: 'country', value: 'Japan' }),
      expect.objectContaining({ dimension: 'character', value: 'Detective' }),
      expect.objectContaining({ dimension: 'franchise', value: 'Example Saga' }),
    ]));
  });

  it('normalizes TMDB plot evidence and treats missing fields as unknown', () => {
    const assignments = providerFeatureAssignments('media-3', {
      tmdbId: 88,
      overview: 'A detective investigates a murder mystery and exposes a corrupt network.',
    }, null, {
      tvmazeId: 89,
    });
    const inferred = buildTasteProfile([{
      mediaId: 'media-3', rating: 8, featureAssignments: assignments,
    }]);
    const absent = buildTasteProfile([{ mediaId: 'media-4', rating: 8 }]);

    expect(inferred.features.some(item => item.dimension === 'theme' && item.value === 'Investigation & Mystery')).toBe(true);
    expect(absent.features).toEqual([]);
  });

  it('does not use unvalidated TVmaze summary themes as preference features', () => {
    const assignments = providerFeatureAssignments('media-5', null, null, {
      tvmazeId: 99,
      summary: 'A detective investigates a murder mystery.',
    });
    expect(assignments.some(item => item.sourceProvider === 'tvmaze' && item.dimension === 'theme')).toBe(false);
  });
});
