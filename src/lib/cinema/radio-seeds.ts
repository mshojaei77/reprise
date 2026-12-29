export const radioSeedTypes = ['actor', 'director', 'writer', 'studio', 'genre', 'theme', 'collection'] as const;
export type RadioSeedType = typeof radioSeedTypes[number] | 'title';

export function validRadioSeedType(value: string): RadioSeedType {
  return value === 'title' || radioSeedTypes.includes(value as typeof radioSeedTypes[number])
    ? value as RadioSeedType : 'title';
}

type ProviderCredit = { name?: unknown; job?: unknown };
type RadioTitle = {
  actors?: readonly string[] | null;
  directors?: readonly string[] | null;
  genres?: readonly string[] | null;
  themes?: readonly string[] | null;
  providerPayload?: Record<string, unknown> | null;
};

function normalized(value: string): string {
  return value.trim().normalize('NFKC').toLocaleLowerCase('en');
}

function records(value: unknown): ProviderCredit[] {
  return Array.isArray(value) ? value.filter((item): item is ProviderCredit =>
    item !== null && typeof item === 'object' && !Array.isArray(item)) : [];
}

function hasValue(values: readonly string[] | null | undefined, target: string): boolean {
  const wanted = normalized(target);
  return values?.some(value => normalized(value) === wanted) ?? false;
}

export function matchesRadioSeed(title: RadioTitle, type: RadioSeedType, value: string): boolean {
  const target = normalized(value);
  if (!target || type === 'title') return false;
  if (type === 'actor') return hasValue(title.actors, value);
  if (type === 'director') return hasValue(title.directors, value);
  if (type === 'genre') return hasValue(title.genres, value);
  if (type === 'theme') return hasValue(title.themes, value);
  const payload = title.providerPayload;
  if (!payload) return false;
  if (type === 'writer') return records(payload.crewCredits).some(credit =>
    typeof credit.name === 'string' && normalized(credit.name) === target &&
    typeof credit.job === 'string' && /writer|screenplay|story/i.test(credit.job));
  if (type === 'studio') return records(payload.productionCompanies).some(company =>
    typeof company.name === 'string' && normalized(company.name) === target);
  const collection = payload.collection;
  return collection !== null && typeof collection === 'object' && !Array.isArray(collection) &&
    typeof (collection as Record<string, unknown>).name === 'string' &&
    normalized((collection as Record<string, string>).name) === target;
}
