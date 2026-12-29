import { providerCanCacheArtwork, providerCanPersistMetadata } from './policy';

export type ProviderField =
  | 'title' | 'overview' | 'releaseDate' | 'runtime' | 'genres' | 'cast' | 'director'
  | 'poster' | 'backdrop' | 'portrait' | 'logo' | 'episodeImage'
  | 'awards' | 'imdbRating' | 'metascore' | 'communityRating' | 'schedule' | 'recommendations' | 'semanticTags';

export type ProviderFieldObservation<T> = {
  provider: string;
  value: T;
  observedAt?: string | Date | null;
  expiresAt?: string | Date | null;
  confidence?: number;
  attribution?: string | null;
};

export type ResolvedProviderField<T> = ProviderFieldObservation<T> & {
  source: 'provider' | 'user';
};

const priorities: Record<ProviderField, readonly string[]> = {
  title: ['tmdb', 'tvmaze'],
  overview: ['tmdb', 'tvmaze'],
  releaseDate: ['tmdb', 'tvmaze'],
  runtime: ['tmdb', 'tvmaze'],
  genres: ['tmdb', 'tvmaze'],
  cast: ['tmdb', 'tvmaze', 'fanart'],
  director: ['tmdb', 'tvmaze'],
  poster: ['tmdb', 'fanart', 'omdb', 'tvmaze'],
  backdrop: ['tmdb', 'fanart', 'tvmaze'],
  portrait: ['tmdb', 'tvmaze', 'fanart', 'wikimedia'],
  logo: ['fanart', 'tmdb'],
  episodeImage: ['tvmaze', 'tmdb'],
  awards: ['omdb'],
  imdbRating: ['omdb'],
  metascore: ['omdb'],
  communityRating: ['tmdb', 'trakt'],
  schedule: ['tvmaze'],
  recommendations: ['trakt', 'tmdb'],
  semanticTags: ['movielens-tag-genome', 'mal', 'kitsu'],
};

const artworkFields = new Set<ProviderField>(['poster', 'backdrop', 'portrait', 'logo', 'episodeImage']);

function valueIsPresent(value: unknown): boolean {
  if (value === null || value === undefined) return false;
  return typeof value !== 'string' || value.trim().length > 0;
}

function timestamp(value: string | Date | null | undefined): number | null {
  if (value instanceof Date) return Number.isFinite(value.getTime()) ? value.getTime() : null;
  if (typeof value !== 'string') return null;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function isProviderEligible(field: ProviderField, provider: string): boolean {
  return artworkFields.has(field) ? providerCanCacheArtwork(provider) : providerCanPersistMetadata(provider);
}

export function rankProviderFieldObservations<T>(
  field: ProviderField,
  observations: readonly ProviderFieldObservation<T>[],
  options: { now?: number; isValid?: (value: T) => boolean } = {},
): ProviderFieldObservation<T>[] {
  const now = options.now ?? Date.now();
  const preference = priorities[field];
  return observations
    .filter(observation => isProviderEligible(field, observation.provider) && valueIsPresent(observation.value)
      && (options.isValid?.(observation.value) ?? true))
    .filter(observation => {
      const expiresAt = timestamp(observation.expiresAt);
      return expiresAt === null || expiresAt > now;
    })
    .sort((left, right) => {
      const leftPriority = preference.indexOf(left.provider);
      const rightPriority = preference.indexOf(right.provider);
      const a = leftPriority < 0 ? preference.length : leftPriority;
      const b = rightPriority < 0 ? preference.length : rightPriority;
      if (a !== b) return a - b;
      const confidence = (right.confidence ?? 0) - (left.confidence ?? 0);
      if (confidence !== 0) return confidence;
      const freshness = (timestamp(right.observedAt) ?? 0) - (timestamp(left.observedAt) ?? 0);
      return freshness || left.provider.localeCompare(right.provider);
    });
}

export function resolveProviderField<T>(
  field: ProviderField,
  observations: readonly ProviderFieldObservation<T>[],
  options: { now?: number; isValid?: (value: T) => boolean; userOverride?: T | null } = {},
): ResolvedProviderField<T> | null {
  if (options.userOverride !== null && options.userOverride !== undefined
    && valueIsPresent(options.userOverride) && (options.isValid?.(options.userOverride) ?? true)) {
    return { provider: 'user', value: options.userOverride, source: 'user' };
  }
  const [best] = rankProviderFieldObservations(field, observations, options);
  return best ? { ...best, source: 'provider' } : null;
}

export function artworkFallbackSources(
  field: Extract<ProviderField, 'poster' | 'backdrop' | 'portrait' | 'logo' | 'episodeImage'>,
  candidates: readonly { provider: string; source: string | null | undefined }[],
): string[] {
  return rankProviderFieldObservations(field, candidates.map(candidate => ({
    provider: candidate.provider,
    value: candidate.source,
  }))).map(candidate => candidate.value).filter((source): source is string => typeof source === 'string');
}
