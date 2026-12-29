import type { SmartCollectionSpec } from '@/lib/db/schema';
import { classifyStoryFeatures } from './story-themes';

export type SmartWatchlistFacets = { genres: string[]; moods: string[]; themes: string[] };
export type SmartWatchlistTitle = {
  kind: string;
  sourceType: string | null;
  language: string | null;
  genres: readonly string[] | null;
  moods: readonly string[] | null;
  themes: readonly string[] | null;
  overview: string | null;
  directors: readonly string[] | null;
  actors: readonly string[] | null;
  runtimeMinutes: number | null;
  releaseYear: number | null;
};

const normalized = (value: string) => value.trim().replace(/\s+/g, ' ').toLocaleLowerCase('en-US');

export function smartWatchlistSeedHint(prompt: string) {
  const quoted = prompt.match(/\b(?:similar to|like)\s+["“]([^"”]+)["”]/i)?.[1]?.trim();
  if (quoted) return quoted;
  return prompt.match(/\b(?:similar to|like)\s+(.+?)(?=\s+(?:without|but|under|before|after|exclude|excluding|with|for)\b|[,.]|$)/i)?.[1]?.trim() ?? '';
}

function recognized(values: readonly string[], prompt: string) {
  const query = normalized(prompt);
  return values.filter(value => {
    const needle = normalized(value);
    return needle.length > 1 && query.includes(needle);
  }).slice(0, 6);
}

export function parseSmartWatchlistPrompt(prompt: string, facets: SmartWatchlistFacets, seedMediaId: string | null): SmartCollectionSpec | null {
  const query = prompt.trim();
  if (query.length < 5 || query.length > 400) return null;
  const lower = normalized(query);
  const kind: SmartCollectionSpec['kind'] = /\banime\b/i.test(query) ? 'anime'
    : /\b(?:tv|series|shows?)\b/i.test(query) ? 'series'
      : /\b(?:movies?|films?)\b/i.test(query) ? 'movie' : '';
  const time = lower.match(/\b(?:under|within|at most|up to|no more than)\s*(\d{1,3})\s*(minutes?|mins?|hours?|hrs?)\b/i);
  const minutes = time ? Math.min(600, Math.max(30, Number(time[1]) * (/hours?|hrs?/i.test(time[2]) ? 60 : 1))) : null;
  const before = lower.match(/\bbefore\s+(18\d{2}|19\d{2}|20\d{2}|21\d{2})\b/);
  const after = lower.match(/\bafter\s+(18\d{2}|19\d{2}|20\d{2}|21\d{2})\b/);
  const genres = recognized(facets.genres, query);
  const moods = recognized(facets.moods, query);
  const themes = recognized(facets.themes, query);
  if (!kind && !genres.length && !moods.length && !themes.length && !minutes && !before && !after && !seedMediaId) return null;
  return {
    version: 1,
    mode: 'smart',
    kind,
    genres,
    moods,
    themes,
    storyIds: [],
    minutes,
    beforeYear: before ? Number(before[1]) : null,
    afterYear: after ? Number(after[1]) : null,
    seedMediaId,
    coverMediaId: null,
    unseen: true,
  };
}

export function matchesSmartWatchlistSpec(title: SmartWatchlistTitle, spec: SmartCollectionSpec, seed?: SmartWatchlistTitle | null) {
  const matchesKind = !spec.kind || (spec.kind === 'anime'
    ? title.sourceType?.toLocaleLowerCase('en-US').includes('anime') ||
      (title.language === 'ja' && title.genres?.includes('Animation'))
    : title.kind === spec.kind);
  const titleGenres = (title.genres ?? []).map(normalized);
  const titleMoods = [...title.moods ?? [], ...title.themes ?? []].map(normalized);
  const titleThemes = (title.themes ?? []).map(normalized);
  const storyIds = classifyStoryFeatures(title.themes ?? [], title.overview ?? '').map(item => item.canonicalThemeId);
  const matchesGenres = spec.genres.every(value => titleGenres.includes(normalized(value)));
  const matchesMoods = spec.moods.every(value => titleMoods.some(item => item.includes(normalized(value))));
  const matchesThemes = spec.themes.every(value => titleThemes.some(item => item.includes(normalized(value))));
  const matchesStoryIds = spec.storyIds.every(value => storyIds.includes(value));
  const matchesTime = !spec.minutes || Boolean(title.runtimeMinutes && title.runtimeMinutes <= spec.minutes);
  const matchesYears = (!spec.beforeYear || Boolean(title.releaseYear && title.releaseYear < spec.beforeYear)) &&
    (!spec.afterYear || Boolean(title.releaseYear && title.releaseYear > spec.afterYear));
  if (!matchesKind || !matchesGenres || !matchesMoods || !matchesThemes || !matchesStoryIds || !matchesTime || !matchesYears) return false;
  if (!spec.seedMediaId) return true;
  if (!seed) return false;
  const seedValues = [...seed.genres ?? [], ...seed.themes ?? [], ...seed.directors ?? [], ...seed.actors ?? []].map(normalized);
  return [...title.genres ?? [], ...title.themes ?? [], ...title.directors ?? [], ...title.actors ?? []]
    .some(value => seedValues.includes(normalized(value)));
}
