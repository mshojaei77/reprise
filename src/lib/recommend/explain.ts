export type ShortReasonContext = {
  dominantFeature?: string | null;
  seedTitle?: string | null;
  seedRating?: number | null;
  seedFavorite?: boolean;
  candidateKind?: string | null;
  candidateLanguage?: string | null;
  candidateGenres?: readonly string[];
  candidateDirectors?: readonly string[];
  candidateActors?: readonly string[];
  candidateSourceType?: string | null;
  positiveFeatures?: readonly string[];
};

const cleanLabel = (value: string) => value.replace(/\s+/g, ' ').trim().slice(0, 60);

function isAnime(context: ShortReasonContext) {
  const source = context.candidateSourceType?.toLocaleLowerCase('en-US') ?? '';
  return source.includes('anime') || (context.candidateLanguage?.toLocaleLowerCase('en-US') === 'ja'
    && (context.candidateGenres ?? []).some(genre => genre.toLocaleLowerCase('en-US') === 'animation'));
}

export function shortReason(context: ShortReasonContext) {
  const seed = cleanLabel(context.seedTitle ?? '');
  const dominant = context.dominantFeature ?? '';
  const separator = dominant.indexOf(':');
  const dimension = separator >= 0 ? dominant.slice(0, separator) : '';
  const value = cleanLabel(separator >= 0 ? dominant.slice(separator + 1) : dominant);
  const animeEvidence = (context.positiveFeatures ?? []).some(feature => /^(?:genre|subgenre|mediaType):(anime|animation|anime series)$/i.test(feature));
  if (isAnime(context) && animeEvidence && !/anime|animation/i.test(value)) {
    return 'Different lane: anime appears in your positive ratings';
  }
  if (seed && context.seedRating !== null && context.seedRating !== undefined && context.seedRating >= 7) {
    return `Because you rated “${seed}” ${context.seedRating}/10`;
  }
  if (seed && context.seedFavorite) return `Because “${seed}” is a favorite`;
  if (value && dimension === 'creator') {
    const matches = (people: readonly string[] | undefined) =>
      (people ?? []).some(person => person.toLocaleLowerCase('en-US') === value.toLocaleLowerCase('en-US'));
    return matches(context.candidateDirectors) ? `More from ${value}` : `More with ${value}`;
  }
  if (value && dimension === 'writer') return `More stories by ${value}`;
  if (value && dimension === 'studio') return `From a studio you enjoy: ${value}`;
  if (value && dimension === 'network') return `From a network you enjoy: ${value}`;
  if (value && dimension === 'country') return `From ${value} cinema`;
  if (value && dimension === 'franchise') return `From a saga you return to: ${value}`;
  if (value && dimension === 'character') return `Features a character you appreciate: ${value}`;
  if (value && (dimension === 'animeTheme' || dimension === 'animeDemographic')) return `Matches your anime interest in ${value}`;
  if (value && ['genre', 'subgenre'].includes(dimension)) return `Matches your ${value} streak`;
  if (value && ['theme', 'combination'].includes(dimension)) return `Matches your ${value} stories`;
  return 'Picked from your taste profile';
}
