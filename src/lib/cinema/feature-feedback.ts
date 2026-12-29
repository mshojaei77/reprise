import type { Title } from './catalog';

export type TitleFeatureFeedbackDimension = 'genre' | 'theme' | 'creator' | 'mediaType' | 'language' | 'era';
export type TitleFeatureFeedbackOption = { dimension: TitleFeatureFeedbackDimension; value: string };

export function titleFeatureFeedbackOptions(title: Pick<Title,
  'genres' | 'themes' | 'directors' | 'actors' | 'kind' | 'language' | 'releaseYear'
>): TitleFeatureFeedbackOption[] {
  const options: TitleFeatureFeedbackOption[] = [];
  const add = (dimension: TitleFeatureFeedbackDimension, value: string | null | undefined) => {
    const normalized = value?.trim().replace(/\s+/g, ' ');
    if (!normalized || /^(?:n\/?a|unknown|undefined|null)$/i.test(normalized) || normalized.length > 120) return;
    if (options.some(option => option.dimension === dimension && option.value.toLocaleLowerCase('en-US') === normalized.toLocaleLowerCase('en-US'))) return;
    options.push({ dimension, value: normalized });
  };
  for (const value of title.genres ?? []) add('genre', value);
  for (const value of title.themes ?? []) add('theme', value);
  for (const value of [...title.directors ?? [], ...title.actors ?? []]) add('creator', value);
  if (title.kind === 'movie' || title.kind === 'series') add('mediaType', title.kind);
  add('language', title.language);
  if (title.releaseYear) add('era', `${Math.floor(title.releaseYear / 10) * 10}s`);
  return options.slice(0, 24);
}
