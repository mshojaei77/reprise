import { isHighRated, isValidPersonalRating } from './rating-rules';

export const COMMUNITY_RELATIVE_MODEL_VERSION = 'community-relative-v2-neutral-default';
export const MAX_COMMUNITY_RELATIVE_ADJUSTMENT = 0.2;
export const DEFAULT_COMMUNITY_RELATIVE_ADJUSTMENT = 0;
const NORMALIZATION_VERSION = 'audience-rating-0-10-v1';

export type CommunityFormat = 'movie' | 'series';
export type CommunityRatingObservation = {
  canonicalTitleId: string;
  provider: 'tmdb' | 'omdb' | 'trakt';
  providerTitleId: string | null;
  originalRating: number;
  originalScaleMin: 0;
  originalScaleMax: 10;
  normalizedRating: number;
  voteCount: number | null;
  ratingSourceIdentity: 'tmdb' | 'imdb' | 'trakt';
  observedAt: string | null;
  mediaFormat: CommunityFormat;
  provenance: string;
  normalizationVersion: typeof NORMALIZATION_VERSION;
};

export type CalibratedCommunityObservation = CommunityRatingObservation & {
  personalRating: number;
  rawDifference: number;
  calibrationBias: number;
  residual: number;
  residualScale: number;
  normalizedResidual: number;
  reliability: number;
};

export type CommunityEvidenceInput = {
  mediaId: string;
  title?: string;
  personalRating: number | null;
  mediaFormat: CommunityFormat | null;
  groupId: string;
  featureKeys: readonly string[];
  observations: readonly CommunityRatingObservation[];
};

export type CommunityTitleSignal = {
  mediaId: string;
  title: string;
  personalRating: number;
  mediaFormat: CommunityFormat;
  independentGroupId: string;
  residual: number;
  confidence: number;
  rawDifference: number;
  observations: CalibratedCommunityObservation[];
};

export type CommunityFeatureSignal = {
  featureKey: string;
  communityDistinctiveness: number;
  communityRelativeAffinity: number;
  comparedTitleCount: number;
  highRatedIndependentTitleCount: number;
  confidence: number;
  sources: string[];
  supportingMediaIds: string[];
  contrastingMediaIds: string[];
  supportingTitles: string[];
  contrastingTitles: string[];
};

export type CommunityCalibration = {
  source: string;
  mediaFormat: CommunityFormat;
  observationCount: number;
  independentTitleCount: number;
  sharedBias: number;
  sourceBias: number;
  formatBias: number;
  residualScale: number;
  voteRegularizer: number | null;
  knownVoteCount: number;
};

export type CommunityRelativeProfile = {
  version: typeof COMMUNITY_RELATIVE_MODEL_VERSION;
  maximumAdjustment: number;
  ratedTitleCount: number;
  comparedTitleCount: number;
  sourceCoverage: Array<{ source: string; mediaFormat: CommunityFormat; count: number; ratedCount: number }>;
  calibrations: CommunityCalibration[];
  titleSignals: CommunityTitleSignal[];
  features: CommunityFeatureSignal[];
};

export type CommunityComparison = {
  source: string;
  mediaFormat: CommunityFormat;
  matchedTitleCount: number;
  averagePersonalRating: number;
  averageCommunityRating: number;
  averageRawDifference: number;
  medianRawDifference: number;
  aboveCommunityCount: number;
  belowCommunityCount: number;
};

export function normalizeCommunityRating(value: unknown, scaleMax = 10): number | null {
  const parsed = typeof value === 'number' ? value : typeof value === 'string' && value.trim()
    ? Number(value.trim()) : Number.NaN;
  if (!Number.isFinite(parsed) || !Number.isFinite(scaleMax) || scaleMax <= 0 || parsed < 0 || parsed > scaleMax) return null;
  return Math.round((parsed / scaleMax) * 10000) / 1000;
}

export function parseCommunityVoteCount(value: unknown): number | null {
  if (typeof value === 'number') return Number.isSafeInteger(value) && value >= 0 ? value : null;
  if (typeof value !== 'string') return null;
  const normalized = value.trim().replaceAll(',', '');
  if (!/^\d+$/.test(normalized)) return null;
  const count = Number(normalized);
  return Number.isSafeInteger(count) ? count : null;
}

export function communityRatingsForTitle(input: {
  mediaId: string;
  kind: string;
  communityRating: unknown;
  communityVotes: unknown;
  communityRatingProvider?: string | null;
  communityProviderTitleId?: string | null;
  communityObservedAt?: Date | string | null;
  imdbRating?: unknown;
  imdbVotes?: unknown;
  imdbRatingSnapshot?: unknown;
  imdbVotesSnapshot?: unknown;
  imdbProviderTitleId?: string | null;
  imdbObservedAt?: Date | string | null;
}): CommunityRatingObservation[] {
  if (input.kind !== 'movie' && input.kind !== 'series') return [];
  const mediaFormat = input.kind;
  const observations: CommunityRatingObservation[] = [];
  const observationDate = (value: Date | string | null | undefined) => {
    const date = value instanceof Date ? value : value ? new Date(value) : null;
    return date && Number.isFinite(date.getTime()) ? date.toISOString() : null;
  };
  const provider = input.communityRatingProvider?.trim().toLocaleLowerCase('en-US');
  if (provider === 'tmdb' || provider === 'trakt') {
    const rating = normalizeCommunityRating(input.communityRating);
    if (rating !== null) observations.push({
      canonicalTitleId: input.mediaId, provider, providerTitleId: input.communityProviderTitleId ?? null,
      originalRating: rating, originalScaleMin: 0, originalScaleMax: 10, normalizedRating: rating,
      voteCount: parseCommunityVoteCount(input.communityVotes), ratingSourceIdentity: provider,
      observedAt: observationDate(input.communityObservedAt), mediaFormat, provenance: `media.community_rating:${provider}`,
      normalizationVersion: NORMALIZATION_VERSION,
    });
  }
  const imdbRating = normalizeCommunityRating(input.imdbRating) ?? normalizeCommunityRating(input.imdbRatingSnapshot);
  if (imdbRating !== null) observations.push({
    canonicalTitleId: input.mediaId, provider: 'omdb', providerTitleId: input.imdbProviderTitleId ?? null,
    originalRating: imdbRating, originalScaleMin: 0, originalScaleMax: 10, normalizedRating: imdbRating,
    voteCount: parseCommunityVoteCount(input.imdbVotes) ?? parseCommunityVoteCount(input.imdbVotesSnapshot),
    ratingSourceIdentity: 'imdb', observedAt: observationDate(input.imdbObservedAt), mediaFormat,
    provenance: input.imdbRating !== null && input.imdbRating !== undefined ? 'media_provider_metadata.omdb.imdbRating' : 'media.imdb_rating_snapshot',
    normalizationVersion: NORMALIZATION_VERSION,
  });
  return dedupeObservations(observations);
}

function wellFormedObservation(observation: CommunityRatingObservation) {
  const expectedSource = observation.provider === 'omdb' ? 'imdb' : observation.provider;
  const expectedRating = normalizeCommunityRating(observation.originalRating, observation.originalScaleMax);
  const validDate = observation.observedAt === null || Number.isFinite(Date.parse(observation.observedAt));
  return expectedRating !== null && observation.originalScaleMin === 0 &&
    observation.normalizationVersion === NORMALIZATION_VERSION &&
    expectedRating === observation.normalizedRating && observation.ratingSourceIdentity === expectedSource &&
    (observation.mediaFormat === 'movie' || observation.mediaFormat === 'series') &&
    (observation.voteCount === null || Number.isSafeInteger(observation.voteCount) && observation.voteCount >= 0) &&
    validDate && observation.canonicalTitleId.trim().length > 0 && Boolean(observation.provenance.trim());
}

function dedupeObservations(observations: readonly CommunityRatingObservation[]) {
  const unique = new Map<string, CommunityRatingObservation>();
  for (const observation of observations) {
    if (!wellFormedObservation(observation)) continue;
    const key = `${observation.canonicalTitleId}:${observation.ratingSourceIdentity}`;
    const existing = unique.get(key);
    if (!existing || (observation.observedAt ?? '') > (existing.observedAt ?? '') ||
        (observation.observedAt === existing.observedAt && (observation.voteCount ?? -1) > (existing.voteCount ?? -1))) {
      unique.set(key, observation);
    }
  }
  return [...unique.values()];
}

function median(values: readonly number[]) {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

function round(value: number, precision = 3) {
  const factor = 10 ** precision;
  return Math.round(value * factor) / factor;
}

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

function titleSourceKey(source: string, format: CommunityFormat) {
  return `${source}:${format}`;
}

export function buildCommunityRelativeProfile(
  evidence: readonly CommunityEvidenceInput[],
  maximumAdjustment = DEFAULT_COMMUNITY_RELATIVE_ADJUSTMENT,
): CommunityRelativeProfile {
  if (!Number.isFinite(maximumAdjustment) || maximumAdjustment < 0 || maximumAdjustment > MAX_COMMUNITY_RELATIVE_ADJUSTMENT) {
    throw new RangeError('Community-relative adjustment must be between 0 and 0.20.');
  }
  const rated = evidence.filter(item => isValidPersonalRating(item.personalRating) && item.mediaFormat !== null);
  const groupCounts = new Map<string, number>();
  for (const item of rated) groupCounts.set(item.groupId, (groupCounts.get(item.groupId) ?? 0) + 1);
  const groupWeight = (groupId: string) => 1 / (groupCounts.get(groupId) ?? 1);
  const rows = rated.flatMap(item => dedupeObservations(item.observations)
    .filter(observation => observation.canonicalTitleId === item.mediaId && observation.mediaFormat === item.mediaFormat)
    .map(observation => ({
      item, observation, groupWeight: groupWeight(item.groupId),
      rawDifference: item.personalRating! - observation.normalizedRating,
    })));
  const sharedByGroup = new Map<string, number[]>();
  for (const row of rows) sharedByGroup.set(row.item.groupId, [...(sharedByGroup.get(row.item.groupId) ?? []), row.rawDifference]);
  const sharedBias = median([...sharedByGroup.values()].map(values => median(values)));
  const providerStats = new Map<string, { rows: typeof rows; independent: Set<string> }>();
  for (const row of rows) {
    const source = row.observation.ratingSourceIdentity;
    const stats = providerStats.get(source) ?? { rows: [], independent: new Set<string>() };
    stats.rows.push(row);
    stats.independent.add(row.item.groupId);
    providerStats.set(source, stats);
  }
  const sourceBias = new Map<string, number>();
  const voteRegularizer = new Map<string, number | null>();
  for (const [source, stats] of providerStats) {
    const byGroup = new Map<string, number[]>();
    for (const row of stats.rows) byGroup.set(row.item.groupId, [...(byGroup.get(row.item.groupId) ?? []), row.rawDifference]);
    const raw = median([...byGroup.values()].map(values => median(values)));
    const shrink = stats.independent.size / (stats.independent.size + 10);
    sourceBias.set(source, sharedBias * (1 - shrink) + raw * shrink);
    const voteByGroup = new Map<string, number[]>();
    for (const row of stats.rows) if (row.observation.voteCount !== null && row.observation.voteCount > 0) {
      voteByGroup.set(row.item.groupId, [...(voteByGroup.get(row.item.groupId) ?? []), row.observation.voteCount]);
    }
    const votes = [...voteByGroup.values()].map(values => median(values));
    voteRegularizer.set(source, votes.length ? Math.max(1, median(votes)) : null);
  }
  const calibrationBySourceFormat = new Map<string, CommunityCalibration>();
  for (const source of providerStats.keys()) {
    for (const format of ['movie', 'series'] as const) {
      const sourceRows = rows.filter(row => row.observation.ratingSourceIdentity === source && row.item.mediaFormat === format);
      const independent = new Set(sourceRows.map(row => row.item.groupId));
      if (!sourceRows.length) continue;
      const byGroup = new Map<string, number[]>();
      for (const row of sourceRows) byGroup.set(row.item.groupId, [...(byGroup.get(row.item.groupId) ?? []), row.rawDifference]);
      const groupDifferences = [...byGroup.values()].map(values => median(values));
      const rawMedian = median(groupDifferences);
      const sourceLevel = sourceBias.get(source) ?? sharedBias;
      const shrink = independent.size / (independent.size + 5);
      const bias = sourceLevel * (1 - shrink) + rawMedian * shrink;
      const scale = Math.max(1, 1.4826 * median(groupDifferences.map(value => Math.abs(value - rawMedian))));
      const sourceVotes = voteRegularizer.get(source) ?? null;
      calibrationBySourceFormat.set(titleSourceKey(source, format), {
        source, mediaFormat: format, observationCount: sourceRows.length,
        independentTitleCount: independent.size, sharedBias: round(sharedBias),
        sourceBias: round(sourceLevel), formatBias: round(bias), residualScale: round(scale),
        voteRegularizer: sourceVotes, knownVoteCount: sourceRows.filter(row => row.observation.voteCount !== null).length,
      });
    }
  }
  const calibrations = new Map(calibrationBySourceFormat);
  const calibratedRows: CalibratedCommunityObservation[] = rows.flatMap(row => {
    const calibration = calibrations.get(titleSourceKey(row.observation.ratingSourceIdentity, row.item.mediaFormat!));
    if (!calibration) return [];
    const voteCount = row.observation.voteCount;
    const reliability = voteCount === null ? 0.25 : voteCount / (voteCount + (calibration.voteRegularizer ?? Math.max(voteCount, 1)));
    const residual = row.rawDifference - calibration.formatBias;
    return [{ ...row.observation, personalRating: row.item.personalRating!, rawDifference: round(row.rawDifference),
      calibrationBias: calibration.formatBias, residual: round(residual), residualScale: calibration.residualScale,
      normalizedResidual: round(clamp(residual / calibration.residualScale, -1, 1)), reliability: round(reliability) }];
  });
  const titleSignals: CommunityTitleSignal[] = rated.flatMap(item => {
    const observations = calibratedRows.filter(row => row.canonicalTitleId === item.mediaId);
    if (!observations.length) return [];
    const confidence = observations.reduce((sum, observation) => sum + observation.reliability, 0) / observations.length;
    const total = observations.reduce((sum, observation) => sum + observation.reliability, 0);
    const residual = total ? observations.reduce((sum, observation) =>
      sum + observation.normalizedResidual * observation.reliability, 0) / total : 0;
    return [{ mediaId: item.mediaId, title: item.title ?? item.mediaId, personalRating: item.personalRating!,
      mediaFormat: item.mediaFormat!, independentGroupId: item.groupId, residual: round(residual),
      confidence: round(confidence), rawDifference: round(median(observations.map(row => row.rawDifference))), observations }];
  });
  const titleMap = new Map(titleSignals.map(item => [item.mediaId, item]));
  const featureRows = new Map<string, Array<{ item: CommunityEvidenceInput; signal: CommunityTitleSignal; weight: number }>>();
  for (const item of rated) {
    const signal = titleMap.get(item.mediaId);
    if (!signal) continue;
    for (const featureKey of new Set(item.featureKeys)) {
      featureRows.set(featureKey, [...(featureRows.get(featureKey) ?? []), {
        item, signal, weight: groupWeight(item.groupId),
      }]);
    }
  }
  const features: CommunityFeatureSignal[] = [...featureRows].map(([featureKey, entries]) => {
    const positive = entries.filter(entry => isHighRated(entry.item.personalRating));
    const positiveIndependent = new Set(positive.map(entry => entry.item.groupId));
    const comparedIndependent = new Set(entries.map(entry => entry.item.groupId));
    const weightedMean = (values: typeof entries) => {
      const weights = values.map(entry => entry.weight * entry.signal.confidence);
      const total = weights.reduce((sum, weight) => sum + weight, 0);
      return total ? values.reduce((sum, entry, index) => sum + entry.signal.residual * weights[index], 0) / total : 0;
    };
    const positiveRaw = weightedMean(positive);
    const positiveShrink = positiveIndependent.size / (positiveIndependent.size + 5);
    const allRaw = weightedMean(entries);
    const allShrink = comparedIndependent.size / (comparedIndependent.size + 5);
    const averageReliability = entries.reduce((sum, entry) => sum + entry.signal.confidence, 0) / Math.max(1, entries.length);
    const confidence = allShrink * averageReliability;
    const sortedPositive = [...positive].sort((a, b) => b.signal.residual - a.signal.residual || a.item.mediaId.localeCompare(b.item.mediaId));
    const sortedNegative = [...positive].sort((a, b) => a.signal.residual - b.signal.residual || a.item.mediaId.localeCompare(b.item.mediaId));
    return {
      featureKey, communityDistinctiveness: round(clamp(positiveRaw * positiveShrink, -1, 1)),
      communityRelativeAffinity: round(clamp(allRaw * allShrink, -1, 1)),
      comparedTitleCount: comparedIndependent.size, highRatedIndependentTitleCount: positiveIndependent.size,
      confidence: round(confidence), sources: [...new Set(entries.flatMap(entry => entry.signal.observations.map(item => item.ratingSourceIdentity)))].sort(),
      supportingMediaIds: sortedPositive.filter(entry => entry.signal.residual > 0).slice(0, 5).map(entry => entry.item.mediaId),
      contrastingMediaIds: sortedNegative.filter(entry => entry.signal.residual < 0).slice(0, 5).map(entry => entry.item.mediaId),
      supportingTitles: sortedPositive.filter(entry => entry.signal.residual > 0).slice(0, 5).map(entry => entry.item.title ?? entry.item.mediaId),
      contrastingTitles: sortedNegative.filter(entry => entry.signal.residual < 0).slice(0, 5).map(entry => entry.item.title ?? entry.item.mediaId),
    };
  });
  const sourceCoverage = [...providerStats].flatMap(([source, stats]) => (['movie', 'series'] as const).map(format => ({
    source, mediaFormat: format, count: stats.rows.filter(row => row.item.mediaFormat === format).length,
    ratedCount: new Set(rated.filter(item => item.mediaFormat === format).map(item => item.mediaId)).size,
  })).filter(item => item.count > 0));
  return {
    version: COMMUNITY_RELATIVE_MODEL_VERSION, maximumAdjustment,
    ratedTitleCount: rated.length, comparedTitleCount: titleSignals.length,
    sourceCoverage, calibrations: [...calibrationBySourceFormat.values()], titleSignals,
    features: features.sort((a, b) => Math.abs(b.communityDistinctiveness) - Math.abs(a.communityDistinctiveness) || a.featureKey.localeCompare(b.featureKey)),
  };
}

export function compareCommunityRatings(evidence: readonly CommunityEvidenceInput[]): CommunityComparison[] {
  const grouped = new Map<string, Array<{ personal: number; community: number }>>();
  for (const item of evidence) {
    if (!isValidPersonalRating(item.personalRating) || !item.mediaFormat) continue;
    for (const observation of dedupeObservations(item.observations)) {
      if (observation.canonicalTitleId !== item.mediaId || observation.mediaFormat !== item.mediaFormat) continue;
      const key = titleSourceKey(observation.ratingSourceIdentity, item.mediaFormat);
      grouped.set(key, [...(grouped.get(key) ?? []), { personal: item.personalRating, community: observation.normalizedRating }]);
    }
  }
  return [...grouped].map(([key, rows]) => {
    const separator = key.lastIndexOf(':');
    const source = key.slice(0, separator);
    const mediaFormat = key.slice(separator + 1) as CommunityFormat;
    const differences = rows.map(row => row.personal - row.community);
    const averagePersonalRating = rows.reduce((sum, row) => sum + row.personal, 0) / rows.length;
    const averageCommunityRating = rows.reduce((sum, row) => sum + row.community, 0) / rows.length;
    return {
      source, mediaFormat, matchedTitleCount: rows.length,
      averagePersonalRating: round(averagePersonalRating, 2), averageCommunityRating: round(averageCommunityRating, 2),
      averageRawDifference: round(averagePersonalRating - averageCommunityRating, 2),
      medianRawDifference: round(median(differences), 2),
      aboveCommunityCount: differences.filter(value => value > 0).length,
      belowCommunityCount: differences.filter(value => value < 0).length,
    };
  }).sort((a, b) => a.source.localeCompare(b.source) || a.mediaFormat.localeCompare(b.mediaFormat));
}

export function comparePersonalCommunityRatings(items: readonly {
  mediaId: string;
  kind: string;
  personalRating: number | null;
  observations?: readonly CommunityRatingObservation[];
}[]) {
  return compareCommunityRatings(items.map(item => ({
    mediaId: item.mediaId,
    personalRating: item.personalRating,
    mediaFormat: item.kind === 'movie' || item.kind === 'series' ? item.kind : null,
    groupId: item.mediaId,
    featureKeys: [],
    observations: item.observations ?? [],
  })));
}
