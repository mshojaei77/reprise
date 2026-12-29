import type { ExplicitTastePreference, TasteDimension } from './taste-model';

export type PreferenceOption = { dimension: TasteDimension; value: string; group: string };

export const personalPreferenceReview: ExplicitTastePreference[] = [
  { dimension: 'genre', value: 'Adventure', state: 'strong' },
  { dimension: 'genre', value: 'Fantasy', state: 'strong' },
  { dimension: 'subgenre', value: 'Superhero', state: 'strong' },
  { dimension: 'subgenre', value: 'Anime', state: 'strong' },
  { dimension: 'subgenre', value: 'Historical Fiction', state: 'strong' },
  { dimension: 'genre', value: 'War', state: 'strong' },
  { dimension: 'genre', value: 'Action', state: 'strong' },
];

export function initialPreferenceReview(
  saved: readonly ExplicitTastePreference[],
  reviewed: boolean,
  personalAccount: boolean,
): ExplicitTastePreference[] {
  if (saved.length || reviewed || !personalAccount) return [...saved];
  return personalPreferenceReview.map(item => ({ ...item }));
}

export const preferenceOptions: PreferenceOption[] = [
  ...['Action', 'Adventure', 'Animation', 'Comedy', 'Crime', 'Documentary', 'Drama', 'Fantasy',
    'History', 'Horror', 'Mystery', 'Romance', 'Science Fiction', 'Thriller', 'War', 'Western']
    .map(value => ({ dimension: 'genre' as const, value, group: 'Genres' })),
  ...['Anime', 'Action Anime', 'Fantasy Anime', 'Superhero', 'Historical Fiction', 'Epic Fantasy', 'War Stories']
    .map(value => ({ dimension: 'subgenre' as const, value, group: 'Stories and forms' })),
  ...['Mythology', 'World-building', 'Character progression', 'Medieval warfare', 'Heroic journey',
    'Survival', 'Resistance', 'Military brotherhood', 'Moral ambiguity', 'Found family']
    .map(value => ({ dimension: 'theme' as const, value, group: 'Themes' })),
  ...['Movie', 'TV Series'].map(value => ({ dimension: 'mediaType' as const, value, group: 'Format' })),
];

export function preferenceKey(preference: Pick<ExplicitTastePreference, 'dimension' | 'value'>) {
  return `${preference.dimension}:${preference.value.trim().toLocaleLowerCase('en-US')}`;
}

export function combinePreferenceOptions(
  existing: readonly ExplicitTastePreference[],
  history: readonly { directors?: readonly string[] | null; actors?: readonly string[] | null;
    language?: string | null; releaseYear?: number | null }[],
): PreferenceOption[] {
  const options = new Map(preferenceOptions.map(option => [preferenceKey(option), option]));
  for (const person of [...history.flatMap(item => [...(item.directors ?? []), ...(item.actors ?? [])])]) {
    const option = { dimension: 'creator' as const, value: person.trim(), group: 'People' };
    if (option.value) options.set(preferenceKey(option), option);
  }
  for (const language of history.map(item => item.language).filter((value): value is string => Boolean(value?.trim()))) {
    const option = { dimension: 'language' as const, value: language.trim(), group: 'Languages' };
    options.set(preferenceKey(option), option);
  }
  for (const decade of new Set(history.flatMap(item =>
    item.releaseYear && item.releaseYear >= 1870 ? [`${Math.floor(item.releaseYear / 10) * 10}s`] : []))) {
    const option = { dimension: 'era' as const, value: decade, group: 'Release eras' };
    options.set(preferenceKey(option), option);
  }
  for (const preference of existing) {
    const option = { ...preference, group: groupFor(preference.dimension) };
    options.set(preferenceKey(preference), option);
  }
  return [...options.values()].sort((a, b) => a.group.localeCompare(b.group) || a.value.localeCompare(b.value));
}

function groupFor(dimension: TasteDimension) {
  switch (dimension) {
    case 'genre': return 'Genres';
    case 'subgenre': return 'Stories and forms';
    case 'theme': return 'Themes';
    case 'combination': return 'Genre combinations';
    case 'mediaType': return 'Format';
    case 'language': return 'Languages';
    case 'era': return 'Release eras';
    case 'creator': return 'People';
    case 'writer': return 'Creative talent';
    case 'studio': return 'Studios';
    case 'network': return 'Networks';
    case 'country': return 'Production countries';
    case 'franchise': return 'Franchises';
    case 'character': return 'Characters';
    case 'animeTheme': return 'Anime themes';
    case 'animeDemographic': return 'Anime demographics';
  }
}
