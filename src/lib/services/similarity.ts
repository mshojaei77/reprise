export type MediaType = 'movie' | 'tv';
export type PreferenceSentiment = 'positive' | 'negative';

export interface MediaFeature {
  id: string | number;
  name?: string;
  role?: string;
}

export interface MediaFeatures {
  id: string | number;
  mediaType: MediaType;
  title?: string;
  genres?: MediaFeature[];
  people?: MediaFeature[];
  keywords?: MediaFeature[];
  networkIds?: Array<string | number>;
  releaseYear?: number;
  voteCount?: number;
  runtimeMinutes?: number;
}

export interface SimilarityWeights {
  people: number;
  genre: number;
  allGenresBonus: number;
  yearProximityPerYear: number;
  maxYearDistance: number;
  popularity: number;
  popularityCap: number;
  network: number;
  runtime: number;
  runtimeMax: number;
  keywords: number;
}

export const DEFAULT_SIMILARITY_WEIGHTS: Readonly<SimilarityWeights> = {
  people: 30,
  genre: 20,
  allGenresBonus: 100,
  yearProximityPerYear: 5,
  maxYearDistance: 10,
  popularity: 5,
  popularityCap: 10,
  network: 50,
  runtime: 1,
  runtimeMax: 20,
  keywords: 10,
};

export interface SimilarityContributions {
  people: number;
  genres: number;
  allGenresBonus: number;
  yearProximity: number;
  popularity: number;
  network: number;
  runtime: number;
  keywords: number;
}

export interface SimilarityResult {
  mediaId: string;
  title?: string;
  score: number;
  rawScore: number;
  reasons: string[];
  contributions: SimilarityContributions;
}

export interface TasteExample {
  media: MediaFeatures;
  sentiment: PreferenceSentiment;
  strength: number;
}

interface WeightedFeature {
  weight: number;
  name?: string;
}

export interface TasteProfile {
  genres: Record<string, WeightedFeature>;
  people: Record<string, WeightedFeature>;
  keywords: Record<string, WeightedFeature>;
  networks: Record<string, WeightedFeature>;
  sampleCount: number;
}

export type SimilarityRankingOptions =
  | {
      mode: 'seed';
      seed: MediaFeatures;
      weights?: Partial<SimilarityWeights>;
    }
  | {
      mode: 'taste';
      profile: TasteProfile;
      weights?: Partial<SimilarityWeights>;
    };

export interface CandidateMedia {
  id: string | number;
  popularity?: number;
  voteCount?: number;
}

export function selectCandidateMedia<T extends CandidateMedia>(
  candidates: T[],
  excludedId: string | number,
  limit: number,
): T[] {
  if (!Number.isInteger(limit) || limit < 0) {
    throw new RangeError('Candidate limit must be a non-negative integer');
  }

  const unique = new Map<string, T>();
  for (const candidate of candidates) {
    const id = String(candidate.id);
    if (id === String(excludedId)) continue;
    const current = unique.get(id);
    if (
      !current ||
      (candidate.popularity ?? 0) > (current.popularity ?? 0) ||
      ((candidate.popularity ?? 0) === (current.popularity ?? 0) &&
        (candidate.voteCount ?? 0) > (current.voteCount ?? 0))
    ) {
      unique.set(id, candidate);
    }
  }

  return [...unique.values()]
    .sort(
      (left, right) =>
        (right.popularity ?? 0) - (left.popularity ?? 0) ||
        (right.voteCount ?? 0) - (left.voteCount ?? 0) ||
        String(left.id).localeCompare(String(right.id)),
    )
    .slice(0, limit);
}

function mergedWeights(overrides?: Partial<SimilarityWeights>): SimilarityWeights {
  const weights = { ...DEFAULT_SIMILARITY_WEIGHTS, ...overrides };
  for (const [name, value] of Object.entries(weights)) {
    if (!Number.isFinite(value) || value < 0) {
      throw new RangeError(`Similarity weight "${name}" must be a non-negative number`);
    }
  }
  return weights;
}

function featureMap(features: MediaFeature[] | undefined): Map<string, MediaFeature> {
  return new Map((features ?? []).map((feature) => [String(feature.id), feature]));
}

function uniqueIds(ids: Array<string | number> | undefined): Set<string> {
  return new Set((ids ?? []).map(String));
}

function finite(value: number | undefined): value is number {
  return value !== undefined && Number.isFinite(value);
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function yearContribution(
  seedYear: number | undefined,
  candidateYear: number | undefined,
  weights: SimilarityWeights,
): number {
  if (!finite(seedYear) || !finite(candidateYear)) return 0;
  const difference = Math.abs(seedYear - candidateYear);
  return (
    Math.max(0, weights.maxYearDistance - Math.min(difference, weights.maxYearDistance)) *
    weights.yearProximityPerYear
  );
}

function yearReason(
  seedYear: number | undefined,
  candidateYear: number | undefined,
  maxYearDistance: number,
): string | null {
  if (!finite(seedYear) || !finite(candidateYear)) return null;
  const difference = Math.abs(seedYear - candidateYear);
  return difference <= maxYearDistance
    ? `Release years are close (${candidateYear} vs. ${seedYear})`
    : null;
}

function emptyContributions(): SimilarityContributions {
  return {
    people: 0,
    genres: 0,
    allGenresBonus: 0,
    yearProximity: 0,
    popularity: 0,
    network: 0,
    runtime: 0,
    keywords: 0,
  };
}

export function scoreSeedSimilarity(
  seed: MediaFeatures,
  candidate: MediaFeatures,
  overrides?: Partial<SimilarityWeights>,
): SimilarityResult {
  const weights = mergedWeights(overrides);
  const contributions = emptyContributions();
  const reasons: string[] = [];

  if (seed.people && candidate.people) {
    const seedPeople = featureMap(seed.people);
    const candidatePeople = featureMap(candidate.people);
    const shared = [...seedPeople.keys()].filter((id) => candidatePeople.has(id));
    contributions.people = shared.length * weights.people;
    if (shared.length) {
      const names = shared
        .map((id) => candidatePeople.get(id)?.name ?? seedPeople.get(id)?.name)
        .filter((name): name is string => Boolean(name));
      reasons.push(
        names.length
          ? `Shared cast or crew: ${names.slice(0, 3).join(', ')}`
          : `Shares ${shared.length} cast or crew member${shared.length === 1 ? '' : 's'}`,
      );
    }
  }

  if (seed.genres && candidate.genres) {
    const seedGenres = featureMap(seed.genres);
    const candidateGenres = featureMap(candidate.genres);
    const shared = [...seedGenres.keys()].filter((id) => candidateGenres.has(id));
    contributions.genres = shared.length * weights.genre;
    if (shared.length) {
      const names = shared
        .map((id) => candidateGenres.get(id)?.name ?? seedGenres.get(id)?.name)
        .filter((name): name is string => Boolean(name));
      reasons.push(
        names.length
          ? `Genre alignment: ${names.slice(0, 4).join(', ')}`
          : `Shares ${shared.length} genre${shared.length === 1 ? '' : 's'}`,
      );
    }

    if (seedGenres.size > 0 && [...seedGenres.keys()].every((id) => candidateGenres.has(id))) {
      contributions.allGenresBonus = weights.allGenresBonus;
      reasons.push('All seed genres match');
    }
  }

  if (seed.releaseYear !== undefined && candidate.releaseYear !== undefined) {
    contributions.yearProximity = yearContribution(
      seed.releaseYear,
      candidate.releaseYear,
      weights,
    );
    const reason = yearReason(
      seed.releaseYear,
      candidate.releaseYear,
      weights.maxYearDistance,
    );
    if (reason && contributions.yearProximity > 0) reasons.push(reason);
  }

  if (finite(candidate.voteCount)) {
    const popularityScore = Math.min(candidate.voteCount / 1000, weights.popularityCap);
    contributions.popularity = popularityScore * weights.popularity;
    if (popularityScore > 0) reasons.push('Established audience interest');
  }

  if (seed.mediaType === 'tv' && candidate.mediaType === 'tv') {
    if (seed.networkIds && candidate.networkIds) {
      const seedNetworks = uniqueIds(seed.networkIds);
      const candidateNetworks = uniqueIds(candidate.networkIds);
      if ([...seedNetworks].some((id) => candidateNetworks.has(id))) {
        contributions.network = weights.network;
        reasons.push('Shares a TV network');
      }
    }
    if (finite(seed.runtimeMinutes) && finite(candidate.runtimeMinutes)) {
      const runtimeDifference = Math.abs(seed.runtimeMinutes - candidate.runtimeMinutes);
      contributions.runtime =
        Math.max(0, weights.runtimeMax - Math.min(runtimeDifference, weights.runtimeMax)) *
        weights.runtime;
      if (contributions.runtime > 0) {
        reasons.push('Episode runtimes are similar');
      }
    }
  }

  const rawScore = Object.values(contributions).reduce((total, value) => total + value, 0);
  let maximumScore = 0;
  if (seed.people && candidate.people) {
    maximumScore += featureMap(seed.people).size * weights.people;
  }
  if (seed.genres && candidate.genres) {
    const genreCount = featureMap(seed.genres).size;
    maximumScore += genreCount * weights.genre;
    if (genreCount > 0) maximumScore += weights.allGenresBonus;
  }
  if (finite(seed.releaseYear) && finite(candidate.releaseYear)) {
    maximumScore += weights.maxYearDistance * weights.yearProximityPerYear;
  }
  if (finite(candidate.voteCount)) {
    maximumScore += weights.popularityCap * weights.popularity;
  }
  if (seed.mediaType === 'tv' && candidate.mediaType === 'tv') {
    if (seed.networkIds && candidate.networkIds && seed.networkIds.length && candidate.networkIds.length) {
      maximumScore += weights.network;
    }
    if (finite(seed.runtimeMinutes) && finite(candidate.runtimeMinutes)) {
      maximumScore += weights.runtimeMax * weights.runtime;
    }
  }

  return {
    mediaId: String(candidate.id),
    title: candidate.title,
    rawScore,
    score: maximumScore > 0 ? clamp(rawScore / maximumScore, 0, 1) : 0,
    reasons,
    contributions,
  };
}

function addFeatureWeight(
  target: Record<string, WeightedFeature>,
  feature: MediaFeature,
  signedStrength: number,
): void {
  const key = String(feature.id);
  const current = target[key];
  target[key] = {
    weight: (current?.weight ?? 0) + signedStrength,
    name: feature.name ?? current?.name,
  };
}

export function buildTasteProfile(examples: TasteExample[]): TasteProfile {
  const profile: TasteProfile = {
    genres: {},
    people: {},
    keywords: {},
    networks: {},
    sampleCount: examples.length,
  };

  for (const example of examples) {
    if (!Number.isFinite(example.strength) || example.strength < 0 || example.strength > 1) {
      throw new RangeError('Taste example strength must be between 0 and 1');
    }
    const sign = example.sentiment === 'positive' ? 1 : -1;
    const signedStrength = sign * example.strength;
    for (const genre of new Map(
      (example.media.genres ?? []).map((feature) => [String(feature.id), feature]),
    ).values()) {
      addFeatureWeight(profile.genres, genre, signedStrength);
    }
    for (const person of new Map(
      (example.media.people ?? []).map((feature) => [String(feature.id), feature]),
    ).values()) {
      addFeatureWeight(profile.people, person, signedStrength);
    }
    for (const keyword of new Map(
      (example.media.keywords ?? []).map((feature) => [String(feature.id), feature]),
    ).values()) {
      addFeatureWeight(profile.keywords, keyword, signedStrength);
    }
    for (const networkId of uniqueIds(example.media.networkIds)) {
      addFeatureWeight(profile.networks, { id: networkId }, signedStrength);
    }
  }
  return profile;
}

function scoreFeatureCategory(
  candidateFeatures: MediaFeature[] | undefined,
  profileFeatures: Record<string, WeightedFeature>,
  categoryWeight: number,
): { raw: number; maximum: number; positiveNames: string[]; negativeNames: string[] } {
  if (!candidateFeatures?.length || !Object.keys(profileFeatures).length) {
    return { raw: 0, maximum: 0, positiveNames: [], negativeNames: [] };
  }

  const candidate = featureMap(candidateFeatures);
  let raw = 0;
  const positiveNames: string[] = [];
  const negativeNames: string[] = [];
  for (const [id, feature] of Object.entries(profileFeatures)) {
    if (!candidate.has(id)) continue;
    raw += feature.weight;
    if (feature.weight > 0) positiveNames.push(feature.name ?? id);
    if (feature.weight < 0) negativeNames.push(feature.name ?? id);
  }
  const maximum = Object.values(profileFeatures).reduce(
    (total, feature) => total + Math.abs(feature.weight),
    0,
  );
  return {
    raw: maximum > 0 ? (raw / maximum) * categoryWeight : 0,
    maximum: maximum > 0 ? categoryWeight : 0,
    positiveNames: [...new Set(positiveNames)],
    negativeNames: [...new Set(negativeNames)],
  };
}

export function scoreTasteProfile(
  profile: TasteProfile,
  candidate: MediaFeatures,
  overrides?: Partial<SimilarityWeights>,
): SimilarityResult {
  const weights = mergedWeights(overrides);
  const contributions = emptyContributions();
  const reasons: string[] = [];
  const categoryResults = [
    {
      key: 'genres' as const,
      result: scoreFeatureCategory(candidate.genres, profile.genres, weights.genre),
      label: 'genres',
    },
    {
      key: 'people' as const,
      result: scoreFeatureCategory(candidate.people, profile.people, weights.people),
      label: 'people',
    },
    {
      key: 'keywords' as const,
      result: scoreFeatureCategory(candidate.keywords, profile.keywords, weights.keywords),
      label: 'keywords',
    },
  ];

  let weightedRaw = 0;
  let maximum = 0;
  for (const { key, result, label } of categoryResults) {
    contributions[key] = result.raw;
    weightedRaw += result.raw;
    maximum += result.maximum;
    if (result.positiveNames.length) {
      reasons.push(
        `Matches ${label} from positive preferences: ${result.positiveNames.slice(0, 3).join(', ')}`,
      );
    }
    if (result.negativeNames.length) {
      reasons.push(
        `Contains ${label} from negative preferences: ${result.negativeNames.slice(0, 3).join(', ')}`,
      );
    }
  }

  if (candidate.mediaType === 'tv' && Object.keys(profile.networks).length) {
    const networkResult = scoreFeatureCategory(
      (candidate.networkIds ?? []).map((id) => ({ id })),
      profile.networks,
      weights.network,
    );
    contributions.network = networkResult.raw;
    weightedRaw += networkResult.raw;
    maximum += networkResult.maximum;
    if (networkResult.positiveNames.length) {
      reasons.push(
        `Matches preferred networks: ${networkResult.positiveNames.slice(0, 3).join(', ')}`,
      );
    }
    if (networkResult.negativeNames.length) {
      reasons.push(
        `Contains a network from negative preferences: ${networkResult.negativeNames.slice(0, 3).join(', ')}`,
      );
    }
  }

  return {
    mediaId: String(candidate.id),
    title: candidate.title,
    rawScore: weightedRaw,
    score: maximum > 0 ? clamp(0.5 + weightedRaw / (2 * maximum), 0, 1) : 0.5,
    reasons,
    contributions,
  };
}

export function rankSimilarMedia(
  candidates: MediaFeatures[],
  options: SimilarityRankingOptions,
): SimilarityResult[] {
  return candidates
    .map((candidate) =>
      options.mode === 'seed'
        ? scoreSeedSimilarity(options.seed, candidate, options.weights)
        : scoreTasteProfile(options.profile, candidate, options.weights),
    )
    .sort(
      (left, right) =>
        right.score - left.score || left.mediaId.localeCompare(right.mediaId),
    );
}
