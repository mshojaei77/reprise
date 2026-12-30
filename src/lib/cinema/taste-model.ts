import { classifyStoryFeatures } from './story-themes';
import {
  HIGH_RATED_THRESHOLD, isHighRated, isValidPersonalRating,
  positiveRatingWeight as sharedPositiveRatingWeight,
} from './rating-rules';
import {
  buildCommunityRelativeProfile, DEFAULT_COMMUNITY_RELATIVE_ADJUSTMENT,
  MAX_COMMUNITY_RELATIVE_ADJUSTMENT, type CommunityRatingObservation, type CommunityRelativeProfile,
} from './community-relative';

export const TASTE_PROFILE_VERSION = 'multi-interest-taste-v13-community-neutral-default';
export const POSITIVE_RATING_ALPHA = 0.1;
export const DEFAULT_SPECIFICITY_DAMPING = 0.5;
export const DEFAULT_COMPLEMENTARY_PROVIDER_WEIGHT = 0.4;
export const FEATURE_SCHEMA_VERSION = 'cinema-features-v2';

export type TasteDimension =
  | 'genre'
  | 'subgenre'
  | 'theme'
  | 'combination'
  | 'mediaType'
  | 'language'
  | 'era'
  | 'creator'
  | 'writer'
  | 'studio'
  | 'network'
  | 'country'
  | 'franchise'
  | 'character'
  | 'animeTheme'
  | 'animeDemographic';

export type PreferenceState = 'strong' | 'interested' | 'neutral' | 'less' | 'excluded';
export type PreferenceHorizon = 'long_term' | 'aspirational' | 'temporary';

export type FeatureAssignmentInput = {
  dimension: TasteDimension;
  value: string;
  sourceProvider: string;
  sourceField: string;
  sourceReference: string;
  confidence: number;
  relevanceStrength: number | null;
  extractionMethod: 'provider' | 'normalization' | 'inference' | 'derived';
};

export type FeatureProvenance = Omit<FeatureAssignmentInput, 'dimension' | 'value'> & {
  canonicalMediaId: string;
  featureId: string;
  featureSchemaVersion: typeof FEATURE_SCHEMA_VERSION;
};

export type MediaFeatureSources = Partial<Record<
  'genres' | 'themes' | 'moods' | 'directors' | 'actors' | 'language' | 'overview',
  string
>>;

export type TasteFeature = { dimension: TasteDimension; value: string; provenance?: readonly FeatureProvenance[] };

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
  communityRatings?: readonly CommunityRatingObservation[];
  featureSources?: MediaFeatureSources;
  featureAssignments?: readonly FeatureAssignmentInput[];
};

type FeatureSource = Omit<TasteEvidence, 'rating'> & { rating?: number | null };
type RatedEvidence = TasteEvidence & { rating: number };
type RatedEvidenceWeight = { item: RatedEvidence; weight: number };
type RatedFeatureEvidence = RatedEvidenceWeight & { feature: TasteFeature; sourceConfidence: number };

export type ExplicitTastePreference = {
  dimension: TasteDimension;
  value: string;
  state: PreferenceState;
  horizon?: PreferenceHorizon;
  expiresAt?: Date | null;
};

export function activeTastePreferences<T extends ExplicitTastePreference>(
  preferences: readonly T[], now = new Date(),
): T[] {
  return preferences.filter(item => !item.expiresAt || item.expiresAt.getTime() > now.getTime());
}

export type FeatureEvidence = TasteFeature & {
  count: number;
  effectiveSupport: number;
  totalRatedSupport: number;
  strongPositiveCount: number;
  positiveCount: number;
  independentPositiveTitleCount: number;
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
  sourceConfidence: number;
  sourceEvidence: FeatureProvenance[];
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
  communityDistinctiveness: number;
  communityRelativeAffinity: number;
  communityComparedTitleCount: number;
  communityHighRatedIndependentTitleCount: number;
  communityConfidence: number;
  communitySources: string[];
  communitySupportingMediaIds: string[];
  communityContrastingMediaIds: string[];
  communitySupportingTitles: string[];
  communityContrastingTitles: string[];
};

export type TasteProfile = {
  version: typeof TASTE_PROFILE_VERSION;
  ratingAlpha: number;
  specificityDamping: number;
  complementaryProviderWeight: number;
  baseline: number | null;
  ratedCount: number;
  effectiveRatedSupport: number;
  features: FeatureEvidence[];
  positiveInterests: FeatureEvidence[];
  negativeInterests: FeatureEvidence[];
  combinations: FeatureEvidence[];
  communityRelative: CommunityRelativeProfile;
};

export type TasteCandidate = Pick<
  TasteEvidence,
  'mediaId' | 'title' | 'genres' | 'themes' | 'moods' | 'directors' | 'actors' |
  'language' | 'kind' | 'sourceType' | 'overview' | 'releaseYear' | 'featureSources' | 'featureAssignments'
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
  communityAdjustment: number;
  communitySignal: number;
  communityFeatures: string[];
};

const priorStrength = 0.5;
const breadthSaturation = 12;
const placeholderFeatures = new Set(['', 'n/a', 'na', 'unknown', 'not available', 'undefined', 'null']);
const validRatings = (rating: number | null): rating is number => isValidPersonalRating(rating);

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
  const canonicalThemeByTerm = new Map<string, string>();
  for (const feature of classifyStoryFeatures(themes, item.overview ?? '')) {
    for (const term of feature.sourceTerms) canonicalThemeByTerm.set(term.toLocaleLowerCase('en-US'), feature.displayLabel);
  }
  const normalizedThemes = themes.map(value => canonicalThemeByTerm.get(value.toLocaleLowerCase('en-US')) ?? value);
  const allText = [
    item.title ?? '',
    ...themes,
    ...moods,
    item.overview ?? '',
  ].join(' ').toLocaleLowerCase('en-US');
  const keywordText = [...normalizedThemes, ...moods].join(' ').toLocaleLowerCase('en-US');
  const normalizedGenres = new Set(genres.map(value => value.toLocaleLowerCase('en-US')));
  const documentary = /documentary|docuseries/i.test(item.sourceType ?? '') ||
    normalizedGenres.has('documentary');
  const features = new Map<string, TasteFeature>();
  const add = (dimension: TasteDimension, value: string, assignment: Omit<FeatureAssignmentInput, 'dimension' | 'value'>) => {
    const clean = normalized(value);
    if (!clean || placeholderFeatures.has(clean.toLocaleLowerCase('en-US'))) return;
    const key = featureKey({ dimension, value: clean });
    const provenance: FeatureProvenance = {
      ...assignment,
      canonicalMediaId: item.mediaId,
      featureId: key,
      featureSchemaVersion: FEATURE_SCHEMA_VERSION,
      confidence: clamp(assignment.confidence, 0, 1),
      relevanceStrength: assignment.relevanceStrength === null ? null : clamp(assignment.relevanceStrength, 0, 1),
    };
    const existing = features.get(key);
    if (!existing) {
      features.set(key, { dimension, value: clean, provenance: [provenance] });
      return;
    }
    const seen = new Set((existing.provenance ?? []).map(source =>
      `${source.sourceProvider}/${source.sourceField}/${source.sourceReference}`));
    if (seen.has(`${provenance.sourceProvider}/${provenance.sourceField}/${provenance.sourceReference}`)) return;
    features.set(key, { ...existing, provenance: [...(existing.provenance ?? []), provenance] });
  };
  const providerSource = (field: string) => item.featureSources?.[
    field as keyof NonNullable<TasteEvidence['featureSources']>
  ] ?? 'tmdb';
  const providerAssignment = (sourceProvider: string, sourceField: string, confidence: number): Omit<FeatureAssignmentInput, 'dimension' | 'value'> => ({
    sourceProvider,
    sourceField,
    sourceReference: `${sourceProvider}:${item.mediaId}:${sourceField}`,
    confidence,
    relevanceStrength: null,
    extractionMethod: 'provider',
  });

  for (const value of genres) add('genre', value, providerAssignment(providerSource('genres'), 'genres', 0.95));
  for (const value of normalizedThemes) add('theme', value, providerAssignment(providerSource('themes'), 'keywords', 0.9));
  for (const value of moods) add('theme', value, providerAssignment(providerSource('moods'), 'moods', 0.8));
  for (const feature of classifyStoryFeatures([], item.overview ?? '')) {
    add('theme', feature.displayLabel, {
      sourceProvider: 'watchify',
      sourceField: 'overview',
      sourceReference: `catalog:${item.mediaId}:overview`,
      confidence: 0.65,
      relevanceStrength: null,
      extractionMethod: 'inference',
    });
  }
  for (const value of cleanValues(item.directors)) add('creator', value, providerAssignment(providerSource('directors'), 'directors', 0.95));
  for (const value of cleanValues(item.actors)) add('creator', value, providerAssignment(providerSource('actors'), 'cast', 0.9));
  for (const assignment of item.featureAssignments ?? []) {
    add(assignment.dimension, assignment.value, {
      sourceProvider: assignment.sourceProvider,
      sourceField: assignment.sourceField,
      sourceReference: assignment.sourceReference,
      confidence: assignment.confidence,
      relevanceStrength: assignment.relevanceStrength,
      extractionMethod: assignment.extractionMethod,
    });
  }

  const addSubgenre = (value: string) => add('subgenre', value, {
    sourceProvider: 'watchify',
    sourceField: 'normalized keywords and overview',
    sourceReference: `catalog:${item.mediaId}:story-text`,
    confidence: 0.55,
    relevanceStrength: null,
    extractionMethod: 'inference',
  });
  const hasGenre = (value: string) => normalizedGenres.has(value);
  const animeKeyword = /\banime\b|\bmanga\b|japanese animation/.test(keywordText) || /\banime\b/i.test(item.sourceType ?? '');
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
      add('combination', `${capitalize(genreValues[left])} + ${capitalize(genreValues[right])}`, {
        sourceProvider: 'watchify',
        sourceField: 'genres',
        sourceReference: `catalog:${item.mediaId}:genre-combination`,
        confidence: 0.7,
        relevanceStrength: null,
        extractionMethod: 'derived',
      });
    }
  }
  if (item.kind) {
    const mediaType = item.kind === 'movie' ? 'Movie' : item.kind === 'episode' ? 'TV Episode'
      : item.kind === 'season' ? 'TV Season' : 'TV Series';
    add('mediaType', mediaType, providerAssignment('catalog', 'media kind', 0.95));
  }
  if (item.language) add('language', item.language, providerAssignment(providerSource('language'), 'original language', 0.95));
  if (item.releaseYear && item.releaseYear >= 1870) {
    add('era', `${Math.floor(item.releaseYear / 10) * 10}s`, providerAssignment('catalog', 'release year', 0.9));
  }

  return [...features.values()];
}

function capitalize(value: string) {
  return value.replace(/\b[a-z]/g, character => character.toLocaleUpperCase('en-US'));
}

export function classifyCinematicFeatures(item: FeatureSource): TasteFeature[] {
  return titleFeatures(item).map(({ dimension, value }) => ({ dimension, value }));
}

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

function featureSourceConfidence(feature: TasteFeature, complementaryProviderWeight: number) {
  const providerWeight = (provider: string) => {
    if (provider === 'tmdb') return 1;
    if (provider === 'omdb' || provider === 'tvmaze') return complementaryProviderWeight;
    if (provider === 'catalog') return 0.85;
    if (provider === 'watchify') return 0.6;
    return 0.65;
  };
  return Math.max(0, ...(feature.provenance ?? []).map(source => {
    return source.confidence * providerWeight(source.sourceProvider);
  }));
}

export function positiveRatingWeight(rating: number, alpha = POSITIVE_RATING_ALPHA) {
  return sharedPositiveRatingWeight(rating, alpha);
}

export function buildTasteProfile(
  evidence: readonly TasteEvidence[],
  prior = priorStrength,
  ratingAlpha = POSITIVE_RATING_ALPHA,
  specificityDamping = DEFAULT_SPECIFICITY_DAMPING,
  complementaryProviderWeight = DEFAULT_COMPLEMENTARY_PROVIDER_WEIGHT,
  communityRelativeAdjustment = DEFAULT_COMMUNITY_RELATIVE_ADJUSTMENT,
): TasteProfile {
  if (!Number.isFinite(prior) || prior < 0) throw new RangeError('Taste prior must be nonnegative.');
  if (!Number.isFinite(specificityDamping) || specificityDamping < 0 || specificityDamping > 1) {
    throw new RangeError('Specificity damping must be between 0 and 1.');
  }
  if (!Number.isFinite(complementaryProviderWeight) || complementaryProviderWeight < 0 || complementaryProviderWeight > 1) {
    throw new RangeError('Complementary provider weight must be between 0 and 1.');
  }
  if (!Number.isFinite(communityRelativeAdjustment) || communityRelativeAdjustment < 0 ||
      communityRelativeAdjustment > MAX_COMMUNITY_RELATIVE_ADJUSTMENT) {
    throw new RangeError('Community-relative adjustment must be between 0 and 0.20.');
  }
  positiveRatingWeight(8, ratingAlpha);
  const unique = [...new Map(evidence.map(item => [item.mediaId, item])).values()];
  const groupCounts = new Map<string, number>();
  for (const item of unique) groupCounts.set(groupKey(item), (groupCounts.get(groupKey(item)) ?? 0) + 1);
  const weights = new Map(unique.map(item => [item.mediaId, 1 / Math.sqrt(groupCounts.get(groupKey(item)) ?? 1)]));
  const rated = unique.filter((item): item is RatedEvidence => validRatings(item.rating));
  const communityRelative = buildCommunityRelativeProfile(unique.map(item => ({
    mediaId: item.mediaId,
    title: item.title,
    personalRating: item.rating,
    mediaFormat: item.kind === 'movie' || item.kind === 'series' ? item.kind : null,
    groupId: groupKey(item),
    featureKeys: titleFeatures(item).map(featureKey),
    observations: item.communityRatings ?? [],
  })), communityRelativeAdjustment);
  const communityByFeature = new Map(communityRelative.features.map(item => [item.featureKey, item]));
  const effectiveRatedSupport = rated.reduce((sum, item) => sum + (weights.get(item.mediaId) ?? 1), 0);
  const baseline = effectiveRatedSupport
    ? rated.reduce((sum, item) => sum + item.rating * (weights.get(item.mediaId) ?? 1), 0) / effectiveRatedSupport
    : null;
  const baselinePositiveRate = effectiveRatedSupport
    ? rated.reduce((sum, item) => sum + (isHighRated(item.rating) ? weights.get(item.mediaId) ?? 1 : 0), 0) / effectiveRatedSupport
    : 0;
  const buckets = new Map<string, {
    feature: TasteFeature;
    items: Array<{ item: TasteEvidence; weight: number; feature: TasteFeature; sourceConfidence: number }>;
  }>();

  for (const item of unique) {
    for (const feature of titleFeatures(item)) {
      const key = featureKey(feature);
      const bucket = buckets.get(key) ?? { feature, items: [] };
      const sourceConfidence = featureSourceConfidence(feature, complementaryProviderWeight);
      bucket.items.push({ item, weight: weights.get(item.mediaId) ?? 1, feature, sourceConfidence });
      buckets.set(key, bucket);
    }
  }

  const features = [...buckets.values()].map(({ feature, items }): FeatureEvidence => {
    const ratedItems = items.filter((entry): entry is RatedFeatureEvidence => validRatings(entry.item.rating));
    const totalWeight = items.reduce((sum, entry) => sum + entry.weight, 0);
    const ratedWeight = ratedItems.reduce((sum, entry) => sum + entry.weight, 0);
    const strongPositive = ratedItems.filter(({ item }) => isHighRated(item.rating));
    const negativeRatings = ratedItems.filter(({ item }) => item.rating <= 4);
    const explicitPositive = items.filter(({ item }) => item.favorite || item.liked || item.wouldRecommend);
    const explicitNegative = items.filter(({ item }) => item.notInterested);
    const positive = strongPositive;
    const negative = negativeRatings;
    const neutral = items.filter(({ item }) => validRatings(item.rating) &&
      item.rating > 4 && item.rating <= HIGH_RATED_THRESHOLD);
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
    const effectivePositiveSupport = positive.reduce((sum, entry) =>
      sum + entry.weight * entry.sourceConfidence * positiveRatingWeight(entry.item.rating, ratingAlpha), 0);
    const effectiveNegativeSupport = negative.reduce((sum, entry) => sum + entry.weight * entry.sourceConfidence, 0);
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
    const sourceConfidence = totalWeight
      ? items.reduce((sum, entry) => sum + entry.weight * entry.sourceConfidence, 0) / totalWeight
      : 0;
    const community = communityByFeature.get(featureKey(feature));
    const specificityWeight = 1 - specificityDamping * (1 - featureSpecificity);
    const positiveBreadth = clamp(Math.log1p(effectivePositiveSupport) / Math.log1p(breadthSaturation), 0, 1);
    const negativeBreadth = clamp(Math.log1p(effectiveNegativeSupport) / Math.log1p(breadthSaturation), 0, 1);
    const positiveLift = adjustedPositiveRate === null ? 0
      : clamp((adjustedPositiveRate - baselinePositiveRate) / Math.max(0.2, 1 - baselinePositiveRate), 0, 1);
    const negativeLift = negativeRatingRate === null ? 0
      : clamp((negativeRatingRate - (1 - baselinePositiveRate)) / Math.max(0.2, baselinePositiveRate), 0, 1);
    const positiveStrength = clamp((0.45 * positiveBreadth +
      sourceConfidence * (0.3 * Math.max(0, affinitySignal) + 0.25 * positiveLift)) *
      confidence * specificityWeight, 0, 1);
    const negativeStrength = clamp((0.55 * negativeBreadth +
      sourceConfidence * (0.3 * Math.max(0, -affinitySignal) + 0.15 * negativeLift)) *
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
    const sourceEvidence = items.flatMap(entry => entry.feature.provenance ?? []);
    return {
      ...feature,
      count: items.length,
      effectiveSupport: totalWeight,
      totalRatedSupport: ratedWeight,
      strongPositiveCount: strongPositive.length,
      positiveCount: positive.length,
      independentPositiveTitleCount: new Set(positive.map(entry => groupKey(entry.item))).size,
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
      sourceConfidence: Math.round(sourceConfidence * 1000) / 1000,
      sourceEvidence,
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
      communityDistinctiveness: community?.communityDistinctiveness ?? 0,
      communityRelativeAffinity: community?.communityRelativeAffinity ?? 0,
      communityComparedTitleCount: community?.comparedTitleCount ?? 0,
      communityHighRatedIndependentTitleCount: community?.highRatedIndependentTitleCount ?? 0,
      communityConfidence: community?.confidence ?? 0,
      communitySources: community?.sources ?? [],
      communitySupportingMediaIds: community?.supportingMediaIds ?? [],
      communityContrastingMediaIds: community?.contrastingMediaIds ?? [],
      communitySupportingTitles: community?.supportingTitles ?? [],
      communityContrastingTitles: community?.contrastingTitles ?? [],
    };
  }).sort((a, b) => b.positiveStrength - a.positiveStrength || b.effectivePositiveSupport - a.effectivePositiveSupport ||
    a.dimension.localeCompare(b.dimension) || a.value.localeCompare(b.value));

  const positiveInterests = features.filter(item => item.positiveCount > 0 && item.positiveStrength >= 0.2);
  const negativeInterests = features.filter(item => item.negativeCount > 0 && item.negativeStrength >= 0.25);
  return {
    version: TASTE_PROFILE_VERSION,
    ratingAlpha,
    specificityDamping,
    complementaryProviderWeight,
    baseline: baseline === null ? null : Math.round(baseline * 100) / 100,
    ratedCount: rated.length,
    effectiveRatedSupport: Math.round(effectiveRatedSupport * 1000) / 1000,
    features,
    positiveInterests,
    negativeInterests,
    combinations: features.filter(item => item.dimension === 'combination'),
    communityRelative,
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
    const horizonWeight = preference.horizon === 'aspirational' ? 0.5 : 1;
    if (preference.state === 'strong') explicit += 1.25 * horizonWeight;
    else if (preference.state === 'interested') explicit += 0.65 * horizonWeight;
    else if (preference.state === 'less') explicit -= 0.55 * horizonWeight;
    if (preference.state !== 'neutral') preferenceMatches.push(`${preference.dimension}:${preference.value}`);
    const learnedFeature = index.get(key)?.feature;
    if (learnedFeature?.positiveStrength) matchingInterests.push(key);
  }

  const uniquePositive = [...new Set(positiveFeatures)];
  const uniqueNegative = [...new Set(negativeFeatures)];
  const uniqueMatches = [...new Set(matchingInterests)];
  const excludedFeatures = new Set(excludedBy);
  const communityMatches = matched.flatMap(({ feature }) => {
    const key = `${feature.dimension}:${feature.value}`;
    if (excludedFeatures.has(key) || feature.communityHighRatedIndependentTitleCount < 2 || feature.communityConfidence <= 0) return [];
    return [{ key, value: feature.communityDistinctiveness, confidence: feature.communityConfidence }];
  });
  const communityWeight = communityMatches.reduce((sum, item) => sum + item.confidence, 0);
  const communitySignal = communityWeight
    ? clamp(communityMatches.reduce((sum, item) => sum + item.value * item.confidence, 0) / communityWeight, -1, 1)
    : 0;
  const communityAdjustment = clamp(communitySignal * profile.communityRelative.maximumAdjustment,
    -profile.communityRelative.maximumAdjustment, profile.communityRelative.maximumAdjustment);
  const communityFeatures = communityMatches.filter(item => Math.abs(item.value) >= 0.15).map(item => item.key);
  const storyInterests = (key: string) => {
    const dimension = key.split(':', 1)[0];
    return ['genre', 'subgenre', 'theme', 'combination', 'creator', 'writer', 'studio', 'network', 'country',
      'franchise', 'character', 'animeTheme', 'animeDemographic', 'era'].includes(dimension);
  };
  const visiblePositive = uniquePositive.filter(storyInterests);
  const visibleNegative = uniqueNegative.filter(storyInterests);
  if (preferenceMatches.some(item => preferences.some(pref => `${pref.dimension}:${pref.value}` === item && pref.state === 'strong'))) {
    reasons.push('Matches an interest you selected');
  } else if (preferenceMatches.some(item => preferences.some(pref => `${pref.dimension}:${pref.value}` === item && pref.state === 'interested'))) {
    reasons.push('Matches an interest you selected');
  }
  if (visiblePositive.length) {
    const [dimension, value] = visiblePositive[0].split(':', 2);
    if (dimension === 'writer') reasons.push(`More stories by ${value}`);
    else if (dimension === 'studio') reasons.push(`From a studio you enjoy: ${value}`);
    else if (dimension === 'network') reasons.push(`From a network you enjoy: ${value}`);
    else if (dimension === 'country') reasons.push(`From ${value} cinema`);
    else if (dimension === 'franchise') reasons.push(`From a saga you return to: ${value}`);
    else if (dimension === 'character') reasons.push(`Features a character you appreciate: ${value}`);
    else if (dimension === 'animeTheme') reasons.push(`Matches your anime interest in ${value}`);
    else if (dimension === 'animeDemographic') reasons.push(`Matches your anime interest in ${value}`);
    else reasons.push(`For your interest in ${visiblePositive.slice(0, 2).map(item => item.split(':').slice(1).join(':')).join(' and ')}`);
  }
  if (visibleNegative.length) reasons.push(`Conflicts with repeated low-rated evidence: ${visibleNegative[0].split(':').slice(1).join(':')}`);
  if (profile.communityRelative.maximumAdjustment > 0) {
    if (communitySignal >= 0.2) reasons.push('Your ratings stand out above public scores for this interest');
    else if (communitySignal <= -0.2) reasons.push('Public ratings are stronger than your past ratings for this interest');
  }

  return {
    score: positive + explicit - 0.55 * negative + communityAdjustment,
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
    communityAdjustment: Math.round(communityAdjustment * 1000) / 1000,
    communitySignal: Math.round(communitySignal * 1000) / 1000,
    communityFeatures,
  };
}
