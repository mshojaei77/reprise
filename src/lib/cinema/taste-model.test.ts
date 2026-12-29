import { describe, expect, it } from 'vitest';
import {
  buildTasteProfile,
  activeTastePreferences,
  classifyCinematicFeatures,
  positiveRatingWeight,
  scoreTasteCandidate,
  type TasteEvidence,
} from './taste-model';

function rated(mediaId: string, rating: number, genres: string[], extra: Partial<TasteEvidence> = {}): TasteEvidence {
  return { mediaId, rating, genres, ...extra };
}

describe('multi-interest taste model', () => {
  it('treats 8, 9 and 10 as strong positive evidence with small configurable increments', () => {
    expect([8, 9, 10].map(rating => positiveRatingWeight(rating))).toEqual([1, 1.1, 1.2]);
    expect(positiveRatingWeight(7)).toBe(0);
    for (const alpha of [0, 0.05, 0.1, 0.15, 0.2]) {
      expect(positiveRatingWeight(8, alpha)).toBe(1);
      expect(positiveRatingWeight(10, alpha)).toBeCloseTo(1 + 2 * alpha);
    }
  });

  it('prioritizes many independent 8/10 ratings over one isolated 10/10', () => {
    const profile = buildTasteProfile([
      ...Array.from({ length: 20 }, (_, index) => rated(`adventure-${index}`, 8, ['Adventure'])),
      rated('isolated-crime', 10, ['Crime']),
    ]);
    const adventure = profile.features.find(item => item.dimension === 'genre' && item.value === 'Adventure')!;
    const crime = profile.features.find(item => item.dimension === 'genre' && item.value === 'Crime')!;

    expect(adventure.positiveCount).toBe(20);
    expect(adventure.independentPositiveTitleCount).toBe(20);
    expect(adventure.independentPositiveSupport).toBe(20);
    expect(adventure.weightedPositiveSupport).toBe(20);
    expect(crime.positiveCount).toBe(1);
    expect(crime.independentPositiveTitleCount).toBe(1);
    expect(crime.weightedPositiveSupport).toBe(1.2);
    expect(adventure.positiveStrength).toBeGreaterThan(crime.positiveStrength);
    expect(profile.positiveInterests.some(item => item.dimension === 'genre' && item.value === 'Crime')).toBe(false);
  });

  it('keeps explicit favorites separate from rating-derived feature evidence', () => {
    const profile = buildTasteProfile([
      { mediaId: 'favorite-crime', rating: null, genres: ['Crime'], favorite: true },
    ]);
    const crime = profile.features.find(item => item.dimension === 'genre' && item.value === 'Crime')!;

    expect(crime).toMatchObject({ positiveCount: 0, explicitPositiveCount: 1, weightedPositiveSupport: 0 });
    expect(profile.positiveInterests.some(item => item.dimension === 'genre' && item.value === 'Crime')).toBe(false);
  });

  it('tracks feature frequency, adjusted positive rate and specificity independently', () => {
    const profile = buildTasteProfile([
      rated('broad-1', 9, ['Drama'], { themes: ['Revenge'] }),
      rated('broad-2', 8, ['Drama'], { themes: ['Revenge'] }),
      rated('broad-3', 7, ['Drama']),
      rated('broad-4', 3, ['Drama']),
      rated('other-1', 8, ['Comedy']),
      rated('other-2', 7, ['Comedy']),
    ]);
    const drama = profile.features.find(item => item.dimension === 'genre' && item.value === 'Drama')!;
    const revenge = profile.features.find(item => item.dimension === 'theme' && item.value === 'Revenge')!;

    expect(drama).toMatchObject({ positiveCount: 2, negativeCount: 1, neutralCount: 1 });
    expect(drama.positiveRatingRate).toBe(0.5);
    expect(drama.adjustedPositiveRate).toBeGreaterThan(0.25);
    expect(revenge.featureSpecificity).toBeGreaterThan(drama.featureSpecificity);
  });

  it('reduces correlated episode evidence while preserving the original title count', () => {
    const profile = buildTasteProfile([
      rated('series', 8, ['Crime', 'Drama'], { parentSeriesId: 'series' }),
      ...Array.from({ length: 8 }, (_, index) =>
        rated(`episode-${index}`, 10, ['Crime', 'Mystery'], { parentSeriesId: 'series' })),
      rated('independent-crime', 9, ['Crime', 'Thriller']),
    ]);

    const crime = profile.features.find(item => item.dimension === 'genre' && item.value === 'Crime');
    expect(crime?.count).toBe(10);
    expect(crime?.independentPositiveTitleCount).toBe(2);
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

  it('weights aspirational preferences lightly and drops expired preferences from the active model', () => {
    const profile = buildTasteProfile([]);
    const candidate = { mediaId: 'aspirational-fantasy', genres: ['Fantasy'] };
    const permanent = scoreTasteCandidate(profile, candidate, [
      { dimension: 'genre', value: 'Fantasy', state: 'interested', horizon: 'long_term' },
    ]);
    const aspirational = scoreTasteCandidate(profile, candidate, [
      { dimension: 'genre', value: 'Fantasy', state: 'interested', horizon: 'aspirational' },
    ]);
    expect(permanent.explicit).toBe(0.65);
    expect(aspirational.explicit).toBeCloseTo(0.325);
    expect(activeTastePreferences([
      { dimension: 'genre', value: 'Fantasy', state: 'interested', horizon: 'temporary', expiresAt: new Date('2026-02-01T00:00:00Z') },
      { dimension: 'genre', value: 'Drama', state: 'interested', horizon: 'temporary', expiresAt: new Date('2026-02-03T00:00:00Z') },
    ], new Date('2026-02-02T00:00:00Z')).map(item => item.value)).toEqual(['Drama']);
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
