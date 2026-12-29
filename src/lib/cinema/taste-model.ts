export const TASTE_PROFILE_VERSION = 'multi-interest-taste-v2-evidence';
export const POSITIVE_RATING_ALPHA = 0.1;

export type TasteDimension =
  | 'genre'
  | 'subgenre'
  | 'theme'
  | 'combination'
  | 'mediaType'
  | 'language'
  | 'era'
  | 'creator';

export type PreferenceState = 'strong' | 'interested' | 'neutral' | 'less' | 'excluded';

export type TasteFeature = { dimension: TasteDimension; value: string };

export type TasteEvidence = {
  mediaId: string;
  title?: string;
  rating: number | null;
  favorite?: boolean;
  liked?: boolean;
  wouldRecommend?: boolean;
  notInterested?: boolean;
  genres?: readonly string[] | null;
  themes?: readonly string[] | null;
  moods?: readonly string[] | null;
  directors?: readonly string[] | null;
  actors?: readonly string[] | null;
  language?: string | null;
  kind?: 'movie' | 'series' | 'season' | 'episode';
  sourceType?: string | null;
  overview?: string | null;
  releaseYear?: number | null;
  parentSeriesId?: string | null;
  collectionId?: string | null;
  groupId?: string | null;
};

type FeatureSource = Omit<TasteEvidence, 'rating'> & { rating?: number | null };
type RatedEvidence = TasteEvidence & { rating: number };
type RatedEvidenceWeight = { item: RatedEvidence; weight: number };

export type ExplicitTastePreference = {
  dimension: TasteDimension;
  value: string;
  state: PreferenceState;
};

export type FeatureEvidence = TasteFeature & {
  count: number;
  effectiveSupport: number;
  totalRatedSupport: number;
  strongPositiveCount: number;
  positiveCount: number;
  negativeCount: number;
  neutralCount: number;
  explicitPositiveCount: number;
  explicitNegativeCount: number;
  independentPositiveSupport: number;
  weightedPositiveSupport: number;
  effectivePositiveSupport: number;
  effectiveNegativeSupport: number;
  positiveRatingRate: number | null;
  negativeRatingRate: number | null;
  adjustedPositiveRate: number | null;
  featureSpecificity: number;
  average: number | null;
  adjustedAverage: number | null;
  relativeAffinity: number | null;
  confidence: number;
  positiveStrength: number;
  negativeStrength: number;
  supportingMediaIds: string[];
  conflictingMediaIds: string[];
  supportingTitles: string[];
  conflictingTitles: string[];
};

export type TasteProfile = {
  version: typeof TASTE_PROFILE_VERSION;
  ratingAlpha: number;
  baseline: number | null;
  ratedCount: number;
  effectiveRatedSupport: number;
  features: FeatureEvidence[];
  positiveInterests: FeatureEvidence[];
  negativeInterests: FeatureEvidence[];
  combinations: FeatureEvidence[];
};

export type TasteCandidate = Pick<
  TasteEvidence,
  'mediaId' | 'title' | 'genres' | 'themes' | 'moods' | 'directors' | 'actors' |
  'language' | 'kind' | 'sourceType' | 'overview' | 'releaseYear'
>;

export type TasteCandidateScore = {
  score: number;
  positive: number;
  negative: number;
  explicit: number;
  excluded: boolean;
  excludedBy: string[];
  positiveFeatures: string[];
  negativeFeatures: string[];
  preferenceMatches: string[];
  matchingInterests: string[];
  reasons: string[];
};

const priorStrength = 3;
const breadthSaturation = 20;
const placeholderFeatures = new Set(['', 'n/a', 'na', 'unknown', 'not available', 'undefined', 'null']);
const validRatings = (rating: number | null): rating is number =>
  rating !== null && Number.isFinite(rating) && rating >= 1 && rating <= 10;

function normalized(value: string) {
  return value.trim().replace(/\s+/g, ' ');
}

function featureKey(feature: TasteFeature) {
  return `${feature.dimension}:${normalized(feature.value).toLocaleLowerCase('en-US')}`;
}

function groupKey(item: TasteEvidence) {
  if (item.parentSeriesId) return `series:${item.parentSeriesId}`;
  if (item.collectionId) return `collection:${item.collectionId}`;
  if (item.groupId) return item.groupId;
  return `title:${item.mediaId}`;
}

function cleanValues(values: readonly string[] | null | undefined) {
  return [...new Set((values ?? []).map(normalized).filter(value =>
    !placeholderFeatures.has(value.toLocaleLowerCase('en-US'))))];
}

function titleFeatures(item: FeatureSource): TasteFeature[] {
  const genres = cleanValues(item.genres);
  const themes = cleanValues(item.themes);
  const moods = cleanValues(item.moods);
  const allText = [
    item.title ?? '',
    ...themes,
    ...moods,
    item.overview ?? '',
  ].join(' ').toLocaleLowerCase('en-US');
  const keywordText = [...themes, ...moods].join(' ').toLocaleLowerCase('en-US');
  const normalizedGenres = new Set(genres.map(value => value.toLocaleLowerCase('en-US')));
  const documentary = /documentary|docuseries/i.test(item.sourceType ?? '') ||
    normalizedGenres.has('documentary');
  const features: TasteFeature[] = genres.map(value => ({ dimension: 'genre', value }));
  features.push(...themes.map(value => ({ dimension: 'theme' as const, value })));
  features.push(...cleanValues(item.directors).map(value => ({ dimension: 'creator' as const, value })));
  features.push(...cleanValues(item.actors).map(value => ({ dimension: 'creator' as const, value })));

  const addSubgenre = (value: string) => features.push({ dimension: 'subgenre', value });
  const hasGenre = (value: string) => normalizedGenres.has(value);
  const animeKeyword = /\banime\b|\bmanga\b|japanese animation/.test(keywordText);
  if (animeKeyword) {
    addSubgenre('Anime');
    if (hasGenre('action')) addSubgenre('Action Anime');
    if (hasGenre('fantasy')) addSubgenre('Fantasy Anime');
  }
  if (/\bsuperhero(?:es)?\b|\bsuper hero(?:es)?\b|comic book|marvel|dc comics|avengers|spider-man|batman|supervillain/.test(allText)) {
    addSubgenre('Superhero');
  }
  if (!documentary && (
    /\bhistorical fiction\b|period drama|historical drama|medieval|ancient rome|ancient greece|feudal japan|samurai era/.test(keywordText) ||
    (hasGenre('history') && [...normalizedGenres].some(value =>
      ['drama', 'adventure', 'action', 'war', 'romance', 'crime'].includes(value)))
  )) addSubgenre('Historical Fiction');
  if (hasGenre('fantasy') && /epic fantasy|high fantasy|mytholog|sword and sorcery|wizard|dragon|kingdom|world-building|worldbuilding/.test(keywordText)) {
    addSubgenre('Epic Fantasy');
  }
  if (hasGenre('war') || /\bmilitary drama\b|warfare|battlefield|military conflict/.test(keywordText)) {
    addSubgenre('War Stories');
  }

  const genreValues = [...normalizedGenres].sort();
  for (let left = 0; left < genreValues.length; left += 1) {
    for (let right = left + 1; right < genreValues.length; right += 1) {
      features.push({
        dimension: 'combination',
        value: `${capitalize(genreValues[left])} + ${capitalize(genreValues[right])}`,
      });
    }
  }
  if (item.kind) {
    const mediaType = item.kind === 'movie' ? 'Movie' : item.kind === 'episode' ? 'TV Episode'
      : item.kind === 'season' ? 'TV Season' : 'TV Series';
    features.push({ dimension: 'mediaType', value: mediaType });
  }
  if (item.language) features.push({ dimension: 'language', value: normalized(item.language) });
  if (item.releaseYear && item.releaseYear >= 1870) {
    features.push({ dimension: 'era', value: `${Math.floor(item.releaseYear / 10) * 10}s` });
  }

  return [...new Map(features.map(feature => [featureKey(feature), feature])).values()];
}

function capitalize(value: string) {
  return value.replace(/\b[a-z]/g, character => character.toLocaleUpperCase('en-US'));
}

export function classifyCinematicFeatures(item: FeatureSource): TasteFeature[] {
  return titleFeatures(item);
}

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

export function positiveRatingWeight(rating: number, alpha = POSITIVE_RATING_ALPHA) {
  if (!Number.isFinite(alpha) || alpha < 0 || alpha > 0.2) {
    throw new RangeError('Positive rating alpha must be between 0 and 0.2.');
  }
  return rating >= 8 && rating <= 10 ? 1 + alpha * (rating - 8) : 0;
}

export function buildTasteProfile(
  evidence: readonly TasteEvidence[],
  prior = priorStrength,
  ratingAlpha = POSITIVE_RATING_ALPHA,
): TasteProfile {
  if (!Number.isFinite(prior) || prior < 0) throw new RangeError('Taste prior must be nonnegative.');
  positiveRatingWeight(8, ratingAlpha);
  const unique = [...new Map(evidence.map(item => [item.mediaId, item])).values()];
  const groupCounts = new Map<string, number>();
  for (const item of unique) groupCounts.set(groupKey(item), (groupCounts.get(groupKey(item)) ?? 0) + 1);
  const weights = new Map(unique.map(item => [item.mediaId, 1 / Math.sqrt(groupCounts.get(groupKey(item)) ?? 1)]));
  const rated = unique.filter((item): item is RatedEvidence => validRatings(item.rating));
  const effectiveRatedSupport = rated.reduce((sum, item) => sum + (weights.get(item.mediaId) ?? 1), 0);
  const baseline = effectiveRatedSupport
    ? rated.reduce((sum, item) => sum + item.rating * (weights.get(item.mediaId) ?? 1), 0) / effectiveRatedSupport
    : null;
  const baselinePositiveRate = effectiveRatedSupport
    ? rated.reduce((sum, item) => sum + (item.rating >= 8 ? weights.get(item.mediaId) ?? 1 : 0), 0) / effectiveRatedSupport
    : 0;
  const buckets = new Map<string, { feature: TasteFeature; items: Array<{ item: TasteEvidence; weight: number }> }>();

  for (const item of unique) {
    for (const feature of titleFeatures(item)) {
      const key = featureKey(feature);
      const bucket = buckets.get(key) ?? { feature, items: [] };
      bucket.items.push({ item, weight: weights.get(item.mediaId) ?? 1 });
      buckets.set(key, bucket);
    }
  }

  const features = [...buckets.values()].map(({ feature, items }): FeatureEvidence => {
    const ratedItems = items.filter((entry): entry is RatedEvidenceWeight => validRatings(entry.item.rating));
    const totalWeight = items.reduce((sum, entry) => sum + entry.weight, 0);
    const ratedWeight = ratedItems.reduce((sum, entry) => sum + entry.weight, 0);
    const strongPositive = ratedItems.filter(({ item }) => item.rating >= 8);
    const negativeRatings = ratedItems.filter(({ item }) => item.rating <= 4);
    const explicitPositive = items.filter(({ item }) => item.favorite || item.liked || item.wouldRecommend);
    const explicitNegative = items.filter(({ item }) => item.notInterested);
    const positive = strongPositive;
    const negative = negativeRatings;
    const neutral = items.filter(({ item }) => validRatings(item.rating) && item.rating >= 5 && item.rating <= 7);
    const average = ratedWeight
      ? ratedItems.reduce((sum, entry) => sum + entry.item.rating! * entry.weight, 0) / ratedWeight
      : null;
    const adjustedAverage = average !== null && baseline !== null
      ? (ratedWeight * average + prior * baseline) / (ratedWeight + prior)
      : null;
    const relativeAffinity = adjustedAverage !== null && baseline !== null ? adjustedAverage - baseline : null;
    const independentPositiveSupport = positive.reduce((sum, entry) => sum + entry.weight, 0);
    const weightedPositiveSupport = positive.reduce((sum, entry) =>
      sum + entry.weight * positiveRatingWeight(entry.item.rating, ratingAlpha), 0);
    const effectivePositiveSupport = weightedPositiveSupport;
    const effectiveNegativeSupport = negative.reduce((sum, entry) => sum + entry.weight, 0);
    const confidence = ratedWeight / (ratedWeight + prior || 1);
    const affinitySignal = relativeAffinity === null ? 0 : clamp(relativeAffinity / 3, -1, 1);
    const positiveRatingRate = ratedItems.length ? positive.length / ratedItems.length : null;
    const negativeRatingRate = ratedItems.length ? negative.length / ratedItems.length : null;
    const adjustedPositiveRate = ratedWeight
      ? (independentPositiveSupport + prior * baselinePositiveRate) / (ratedWeight + prior)
      : null;
    const featureSpecificity = ratedWeight && effectiveRatedSupport > 0
      ? clamp(Math.log((effectiveRatedSupport + 1) / (ratedWeight + 1)) / Math.log(effectiveRatedSupport + 1), 0, 1)
      : 0;
    const specificityWeight = 0.65 + 0.35 * featureSpecificity;
    const positiveBreadth = clamp(Math.log1p(weightedPositiveSupport) / Math.log1p(breadthSaturation), 0, 1);
    const negativeBreadth = clamp(Math.log1p(effectiveNegativeSupport) / Math.log1p(breadthSaturation), 0, 1);
    const positiveLift = adjustedPositiveRate === null ? 0
      : clamp((adjustedPositiveRate - baselinePositiveRate) / Math.max(0.2, 1 - baselinePositiveRate), 0, 1);
    const negativeLift = negativeRatingRate === null ? 0
      : clamp((negativeRatingRate - (1 - baselinePositiveRate)) / Math.max(0.2, baselinePositiveRate), 0, 1);
    const positiveStrength = clamp((0.65 * positiveBreadth + 0.2 * Math.max(0, affinitySignal) + 0.15 * positiveLift) *
      confidence * specificityWeight, 0, 1);
    const negativeStrength = clamp((0.65 * negativeBreadth + 0.2 * Math.max(0, -affinitySignal) + 0.15 * negativeLift) *
      confidence * specificityWeight, 0, 1);
    const groups = new Set<string>();
    const representatives = positive.slice().sort((a, b) => b.weight - a.weight ||
      (b.item.rating ?? 0) - (a.item.rating ?? 0) || a.item.mediaId.localeCompare(b.item.mediaId))
      .filter(({ item }) => {
        const group = groupKey(item);
        if (groups.has(group)) return false;
        groups.add(group);
        return true;
      }).slice(0, 5);
    return {
      ...feature,
      count: items.length,
      effectiveSupport: totalWeight,
      totalRatedSupport: ratedWeight,
      strongPositiveCount: strongPositive.length,
      positiveCount: positive.length,
      negativeCount: negative.length,
      neutralCount: neutral.length,
      explicitPositiveCount: explicitPositive.length,
      explicitNegativeCount: explicitNegative.length,
      independentPositiveSupport: Math.round(independentPositiveSupport * 1000) / 1000,
      weightedPositiveSupport: Math.round(weightedPositiveSupport * 1000) / 1000,
      effectivePositiveSupport,
      effectiveNegativeSupport,
      positiveRatingRate: positiveRatingRate === null ? null : Math.round(positiveRatingRate * 1000) / 1000,
      negativeRatingRate: negativeRatingRate === null ? null : Math.round(negativeRatingRate * 1000) / 1000,
      adjustedPositiveRate: adjustedPositiveRate === null ? null : Math.round(adjustedPositiveRate * 1000) / 1000,
      featureSpecificity: Math.round(featureSpecificity * 1000) / 1000,
      average: average === null ? null : Math.round(average * 100) / 100,
      adjustedAverage: adjustedAverage === null ? null : Math.round(adjustedAverage * 100) / 100,
      relativeAffinity: relativeAffinity === null ? null : Math.round(relativeAffinity * 100) / 100,
      confidence: Math.round(confidence * 1000) / 1000,
      positiveStrength: Math.round(positiveStrength * 1000) / 1000,
      negativeStrength: Math.round(negativeStrength * 1000) / 1000,
      supportingMediaIds: representatives.map(entry => entry.item.mediaId),
      conflictingMediaIds: negative.slice().sort((a, b) => (a.item.rating ?? 11) - (b.item.rating ?? 11))
        .slice(0, 5).map(entry => entry.item.mediaId),
      supportingTitles: representatives.map(entry => entry.item.title ?? entry.item.mediaId),
      conflictingTitles: negative.slice().sort((a, b) => (a.item.rating ?? 11) - (b.item.rating ?? 11))
        .slice(0, 5).map(entry => entry.item.title ?? entry.item.mediaId),
    };
  }).sort((a, b) => b.positiveStrength - a.positiveStrength || b.effectivePositiveSupport - a.effectivePositiveSupport ||
    a.dimension.localeCompare(b.dimension) || a.value.localeCompare(b.value));

  const positiveInterests = features.filter(item => item.positiveCount > 0 && item.positiveStrength >= 0.2);
  const negativeInterests = features.filter(item => item.negativeCount > 0 && item.negativeStrength >= 0.25);
  return {
    version: TASTE_PROFILE_VERSION,
    ratingAlpha,
    baseline: baseline === null ? null : Math.round(baseline * 100) / 100,
    ratedCount: rated.length,
    effectiveRatedSupport: Math.round(effectiveRatedSupport * 1000) / 1000,
    features,
    positiveInterests,
    negativeInterests,
    combinations: features.filter(item => item.dimension === 'combination'),
  };
}

const matchingIndexes = new WeakMap<TasteProfile, Map<string, { feature: FeatureEvidence; rank: number }>>();

export function scoreTasteCandidate(
  profile: TasteProfile,
  candidate: TasteCandidate,
  preferences: readonly ExplicitTastePreference[] = [],
): TasteCandidateScore {
  const candidateFeatures = new Map(titleFeatures(candidate).map(feature => [featureKey(feature), feature]));
  let positive = 0;
  let negative = 0;
  let explicit = 0;
  const positiveFeatures: string[] = [];
  const negativeFeatures: string[] = [];
  const preferenceMatches: string[] = [];
  const matchingInterests: string[] = [];
  const excludedBy: string[] = [];
  const reasons: string[] = [];

  let learned = matchingIndexes.get(profile);
  if (!learned) {
    learned = new Map(profile.features.map((feature, rank) => [featureKey(feature), { feature, rank }]));
    matchingIndexes.set(profile, learned);
  }
  const index = learned;
  const matched = [...candidateFeatures.keys()].flatMap(key => {
    const entry = index.get(key);
    return entry ? [entry] : [];
  }).sort((a, b) => a.rank - b.rank);
  for (const { feature } of matched) {
    const key = `${feature.dimension}:${feature.value}`;
    if (feature.positiveStrength > 0) {
      positive += feature.positiveStrength;
      positiveFeatures.push(key);
      matchingInterests.push(key);
    }
    if (feature.negativeStrength > 0) {
      const shield = Math.max(0, 1 - feature.positiveStrength);
      const penalty = feature.negativeStrength * shield;
      negative += penalty;
      if (penalty > 0.2) negativeFeatures.push(key);
    }
  }

  for (const preference of preferences) {
    const key = featureKey(preference);
    if (!candidateFeatures.has(key)) continue;
    if (preference.state === 'excluded') {
      excludedBy.push(`${preference.dimension}:${preference.value}`);
      continue;
    }
    if (preference.state === 'strong') explicit += 1.25;
    else if (preference.state === 'interested') explicit += 0.65;
    else if (preference.state === 'less') explicit -= 0.55;
    if (preference.state !== 'neutral') preferenceMatches.push(`${preference.dimension}:${preference.value}`);
    const learnedFeature = index.get(key)?.feature;
    if (learnedFeature?.positiveStrength) matchingInterests.push(key);
  }

  const uniquePositive = [...new Set(positiveFeatures)];
  const uniqueNegative = [...new Set(negativeFeatures)];
  const uniqueMatches = [...new Set(matchingInterests)];
  const storyInterests = (key: string) => {
    const dimension = key.split(':', 1)[0];
    return ['genre', 'subgenre', 'theme', 'combination', 'creator', 'era'].includes(dimension);
  };
  const visiblePositive = uniquePositive.filter(storyInterests);
  const visibleNegative = uniqueNegative.filter(storyInterests);
  if (preferenceMatches.some(item => preferences.some(pref => `${pref.dimension}:${pref.value}` === item && pref.state === 'strong'))) {
    reasons.push('Matches an interest you selected');
  } else if (preferenceMatches.some(item => preferences.some(pref => `${pref.dimension}:${pref.value}` === item && pref.state === 'interested'))) {
    reasons.push('Matches an interest you selected');
  }
  if (visiblePositive.length) reasons.push(`For your interest in ${visiblePositive.slice(0, 2).map(item => item.split(':').slice(1).join(':')).join(' and ')}`);
  if (visibleNegative.length) reasons.push(`Conflicts with repeated low-rated evidence: ${visibleNegative[0].split(':').slice(1).join(':')}`);

  return {
    score: positive + explicit - 0.55 * negative,
    positive: Math.round(positive * 1000) / 1000,
    negative: Math.round(negative * 1000) / 1000,
    explicit: Math.round(explicit * 1000) / 1000,
    excluded: excludedBy.length > 0,
    excludedBy,
    positiveFeatures: uniquePositive,
    negativeFeatures: uniqueNegative,
    preferenceMatches: [...new Set(preferenceMatches)],
    matchingInterests: uniqueMatches,
    reasons,
  };
}
