import { describe, expect, it } from 'vitest';
import {
  buildTasteProfile,
  classifyCinematicFeatures,
  scoreTasteCandidate,
  type TasteEvidence,
} from './taste-model';

function rated(mediaId: string, rating: number, genres: string[], extra: Partial<TasteEvidence> = {}): TasteEvidence {
  return { mediaId, rating, genres, ...extra };
}

describe('multi-interest taste model', () => {
  it('reduces correlated episode evidence while preserving the original title count', () => {
    const profile = buildTasteProfile([
      rated('series', 8, ['Crime', 'Drama'], { parentSeriesId: 'series' }),
      ...Array.from({ length: 8 }, (_, index) =>
        rated(`episode-${index}`, 10, ['Crime', 'Mystery'], { parentSeriesId: 'series' })),
      rated('independent-crime', 9, ['Crime', 'Thriller']),
    ]);

    const crime = profile.features.find(item => item.dimension === 'genre' && item.value === 'Crime');
    expect(crime?.count).toBe(10);
    expect(crime?.effectiveSupport).toBeLessThan(5);
    expect(crime?.effectiveSupport).toBeGreaterThan(2);
  });

  it('diminishes repeated franchise evidence without deleting its title-level support', () => {
    const profile = buildTasteProfile([
      rated('franchise-1', 9, ['Adventure', 'Fantasy'], { collectionId: 'collection-a' }),
      rated('franchise-2', 10, ['Adventure', 'Fantasy'], { collectionId: 'collection-a' }),
      rated('franchise-3', 8, ['Adventure', 'Fantasy'], { collectionId: 'collection-a' }),
      rated('franchise-4', 9, ['Adventure', 'Fantasy'], { collectionId: 'collection-a' }),
      rated('other-1', 9, ['Adventure']),
      rated('other-2', 8, ['Adventure']),
    ]);
    const adventure = profile.features.find(item => item.dimension === 'genre' && item.value === 'Adventure');
    const fantasy = profile.features.find(item => item.dimension === 'genre' && item.value === 'Fantasy');

    expect(adventure?.count).toBe(6);
    expect(adventure!.effectiveSupport).toBeLessThan(4.5);
    expect(fantasy!.effectiveSupport).toBe(2);
  });

  it('separates frequency, positive and negative evidence, and Bayesian affinity', () => {
    const profile = buildTasteProfile([
      rated('adventure-1', 10, ['Adventure']),
      rated('adventure-2', 9, ['Adventure']),
      rated('adventure-3', 2, ['Adventure']),
      rated('drama-1', 7, ['Drama']),
      rated('drama-2', 7, ['Drama']),
      rated('drama-3', 7, ['Drama']),
    ]);
    const adventure = profile.features.find(item => item.dimension === 'genre' && item.value === 'Adventure');
    const drama = profile.features.find(item => item.dimension === 'genre' && item.value === 'Drama');

    expect(adventure).toMatchObject({ count: 3, positiveCount: 2, negativeCount: 1 });
    expect(adventure!.effectivePositiveSupport).toBeGreaterThan(0);
    expect(adventure!.effectiveNegativeSupport).toBeGreaterThan(0);
    expect(adventure!.adjustedAverage).toBeDefined();
    expect(drama!.neutralCount).toBe(3);
    expect(drama!.positiveCount).toBe(0);
  });

  it('extracts supported subgenres and genre combinations conservatively', () => {
    const anime = classifyCinematicFeatures({
      mediaId: 'anime',
      rating: 9,
      genres: ['Animation', 'Action', 'Fantasy'],
      themes: ['anime', 'manga', 'supernatural'],
      language: 'ja',
    });
    const japaneseDrama = classifyCinematicFeatures({
      mediaId: 'drama',
      rating: 8,
      genres: ['Drama'],
      themes: ['family', 'coming of age'],
      language: 'ja',
    });

    expect(anime).toContainEqual({ dimension: 'subgenre', value: 'Anime' });
    expect(anime).toContainEqual({ dimension: 'subgenre', value: 'Action Anime' });
    expect(anime).toContainEqual({ dimension: 'combination', value: 'Action + Fantasy' });
    expect(japaneseDrama).not.toContainEqual({ dimension: 'subgenre', value: 'Anime' });
  });

  it('keeps negative evidence localized and shields established positive interests', () => {
    const profile = buildTasteProfile([
      rated('hero-1', 10, ['Action', 'Adventure'], { themes: ['superhero'] }),
      rated('hero-2', 9, ['Action', 'Adventure'], { themes: ['superhero'] }),
      rated('bad-hero', 2, ['Action'], { themes: ['superhero', 'body horror'] }),
      rated('horror-1', 2, ['Horror'], { themes: ['body horror'] }),
      rated('horror-2', 3, ['Horror'], { themes: ['body horror'] }),
    ]);
    const candidate = scoreTasteCandidate(profile, {
      mediaId: 'new-hero',
      genres: ['Action', 'Adventure'],
      themes: ['superhero'],
    });

    expect(candidate.excluded).toBe(false);
    expect(candidate.positiveFeatures).toContain('subgenre:Superhero');
    expect(candidate.negativeFeatures).not.toContain('genre:Action');
  });

  it('uses explicit choices as separate ranking evidence and honors exclusions', () => {
    const profile = buildTasteProfile([]);
    const candidate = { mediaId: 'new-anime', genres: ['Animation', 'Fantasy'], themes: ['anime', 'manga'] };
    const selected = scoreTasteCandidate(profile, candidate, [
      { dimension: 'subgenre', value: 'Anime', state: 'strong' },
      { dimension: 'genre', value: 'Fantasy', state: 'interested' },
    ]);
    const excluded = scoreTasteCandidate(profile, candidate, [
      { dimension: 'subgenre', value: 'Anime', state: 'excluded' },
    ]);

    expect(selected.explicit).toBe(1.9);
    expect(selected.preferenceMatches).toContain('subgenre:Anime');
    expect(excluded.excluded).toBe(true);
    expect(excluded.excludedBy).toContain('subgenre:Anime');
  });

  it('does not present language and media format as learned story interests', () => {
    const profile = buildTasteProfile([
      rated('english-movie-1', 9, [], { language: 'en', kind: 'movie' }),
      rated('english-movie-2', 8, [], { language: 'en', kind: 'movie' }),
    ]);
    const candidate = scoreTasteCandidate(profile, {
      mediaId: 'english-movie-3',
      language: 'en',
      kind: 'movie',
    });

    expect(candidate.reasons).toEqual([]);
    expect(candidate.matchingInterests).toContain('language:en');
    expect(candidate.matchingInterests).toContain('mediaType:Movie');
  });
});
