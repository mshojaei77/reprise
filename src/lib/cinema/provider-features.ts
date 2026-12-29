import type { FeatureAssignmentInput, MediaFeatureSources } from './taste-model';
import { classifyStoryFeatures } from './story-themes';

type ProviderPayload = Record<string, unknown> | null | undefined;
export type TmdbTasteFields = {
  genres: string[];
  themes: string[];
  moods: string[];
  directors: string[];
  actors: string[];
  language: string | null;
  overview: string | null;
  releaseYear: number | null;
};

function record(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null;
}

function records(value: unknown) {
  return Array.isArray(value) ? value.map(record).filter((item): item is Record<string, unknown> => item !== null) : [];
}

function strings(value: unknown): string[] {
  if (Array.isArray(value)) return value.flatMap(item => typeof item === 'string' ? [item] : []);
  return typeof value === 'string' ? value.split(',') : [];
}

function usable(value: string) {
  const clean = value.trim().replace(/\s+/g, ' ');
  return clean && !['n/a', 'na', 'unknown', 'not available', 'undefined', 'null'].includes(clean.toLocaleLowerCase('en-US'))
    ? clean : null;
}

function providerId(provider: string, payload: ProviderPayload, fallback: string) {
  const id = payload?.tmdbId ?? payload?.imdbId ?? payload?.tvmazeId;
  return `${provider}:${typeof id === 'string' || typeof id === 'number' ? id : fallback}`;
}

export function tmdbTasteFields(payload: ProviderPayload): TmdbTasteFields {
  const releaseYear = typeof payload?.releaseYear === 'number' && Number.isInteger(payload.releaseYear)
    ? payload.releaseYear : null;
  return {
    genres: strings(payload?.genres),
    themes: strings(payload?.themes),
    moods: [],
    directors: strings(payload?.directors),
    actors: strings(payload?.actors),
    language: typeof payload?.language === 'string' ? payload.language : null,
    overview: typeof payload?.overview === 'string' ? payload.overview : null,
    releaseYear,
  };
}

function normalizedFieldValues(value: unknown) {
  const values = Array.isArray(value) ? value : typeof value === 'string' ? value.split(',') : [];
  return new Set(values.filter((entry): entry is string => typeof entry === 'string')
    .map(entry => entry.trim().replace(/\s+/g, ' ').toLocaleLowerCase('en-US')).filter(Boolean));
}

export function sourceForFeatureField(values: readonly string[] | null | undefined, tmdb: unknown, omdb: unknown) {
  const actual = (values ?? []).map(value => value.trim().replace(/\s+/g, ' ').toLocaleLowerCase('en-US'));
  if (!actual.length) return 'catalog';
  const includesAll = (source: Set<string>) => actual.every(value => source.has(value));
  if (includesAll(normalizedFieldValues(tmdb))) return 'tmdb';
  if (includesAll(normalizedFieldValues(omdb))) return 'omdb';
  return 'catalog';
}

export function mediaFeatureSources(
  values: { genres?: readonly string[] | null; themes?: readonly string[] | null; moods?: readonly string[] | null;
    directors?: readonly string[] | null; actors?: readonly string[] | null; language?: string | null; overview?: string | null },
  tmdb: ProviderPayload,
  omdb: ProviderPayload,
): MediaFeatureSources {
  return {
    genres: sourceForFeatureField(values.genres, tmdb?.genres, omdb?.genres),
    themes: sourceForFeatureField(values.themes, tmdb?.themes, null),
    moods: 'catalog',
    directors: sourceForFeatureField(values.directors, tmdb?.directors, omdb?.directors),
    actors: sourceForFeatureField(values.actors, tmdb?.actors, omdb?.actors),
    language: sourceForFeatureField(values.language ? [values.language] : [], tmdb?.language, omdb?.language),
    overview: sourceForFeatureField(values.overview ? [values.overview] : [], tmdb?.overview, omdb?.overview),
  };
}

export function providerFeatureAssignments(
  mediaId: string,
  tmdb: ProviderPayload,
  omdb: ProviderPayload,
  tvmaze: ProviderPayload,
): FeatureAssignmentInput[] {
  const result: FeatureAssignmentInput[] = [];
  const add = (provider: string, payload: ProviderPayload, dimension: FeatureAssignmentInput['dimension'], field: string,
    values: readonly string[], confidence = 0.9, extractionMethod: FeatureAssignmentInput['extractionMethod'] = 'provider') => {
    const sourceReference = providerId(provider, payload, mediaId);
    for (const raw of values) {
      const value = usable(raw);
      if (!value) continue;
      result.push({
        dimension, value, sourceProvider: provider, sourceField: field, sourceReference,
        confidence, relevanceStrength: null, extractionMethod,
      });
    }
  };

  for (const [provider, source] of [['tmdb', tmdb], ['omdb', omdb], ['tvmaze', tvmaze]] as const) {
    if (!source) continue;
    const confidence = provider === 'tmdb' ? 0.95 : 0.82;
    add(provider, source, 'genre', 'genres', strings(source.genres), confidence);
  }

  const tmdbCrew = records(tmdb?.crewCredits);
  add('tmdb', tmdb, 'writer', 'crewCredits', tmdbCrew.filter(person =>
    /^(writer|screenplay|story|teleplay)$/i.test(String(person.job ?? '')))
    .map(person => String(person.name ?? '')), 0.93);
  add('tmdb', tmdb, 'studio', 'productionCompanies', records(tmdb?.productionCompanies)
    .map(company => String(company.name ?? '')), 0.9);
  add('tmdb', tmdb, 'network', 'networks', strings(tmdb?.networks), 0.9);
  add('tmdb', tmdb, 'country', 'productionCountries', strings(tmdb?.productionCountries), 0.85);
  add('tmdb', tmdb, 'character', 'castCredits.character', records(tmdb?.castCredits)
    .slice(0, 12).map(person => String(person.character ?? '')), 0.72);
  const collection = record(tmdb?.collection);
  add('tmdb', tmdb, 'franchise', 'collection.name', collection?.name ? [String(collection.name)] : [], 0.95);

  add('omdb', omdb, 'writer', 'writers', [...strings(omdb?.writers), ...strings(omdb?.Writer)], 0.82);
  add('omdb', omdb, 'country', 'country', strings(omdb?.country ?? omdb?.Country), 0.8);
  add('tvmaze', tvmaze, 'network', 'network', [String(tvmaze?.network ?? ''), String(tvmaze?.webChannel ?? '')], 0.88);
  const premiered = typeof tvmaze?.premiered === 'string' ? Number(tvmaze.premiered.slice(0, 4)) : NaN;
  if (Number.isInteger(premiered) && premiered >= 1870) {
    add('tvmaze', tvmaze, 'era', 'premiered', [`${Math.floor(premiered / 10) * 10}s`], 0.85);
  }

  for (const [provider, payload, field] of [
    ['tmdb', tmdb, 'themes'],
    ['tmdb', tmdb, 'overview'],
  ] as const) {
    const rawThemes = field === 'themes' ? strings(payload?.themes) : [];
    const overviewField = field === 'overview' ? 'overview' : null;
    const overviewValue = overviewField ? payload?.[overviewField] : null;
    const overview = typeof overviewValue === 'string' ? overviewValue : '';
    for (const theme of classifyStoryFeatures(rawThemes, overview)) {
      const method = theme.provenance[0] === 'tmdb-keyword' ? 'normalization' : 'inference';
      add(provider, payload, 'theme', field, [theme.displayLabel], method === 'normalization' ? 0.7 : 0.62, method);
    }
  }
  // TVmaze plot summaries remain available in title detail; they are not preference evidence after the grouped holdout ablation.

  return result;
}
