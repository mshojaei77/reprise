import {
  buildTasteProfile,
  classifyCinematicFeatures,
  positiveRatingWeight,
  scoreTasteCandidate,
  DEFAULT_SPECIFICITY_DAMPING,
  DEFAULT_COMPLEMENTARY_PROVIDER_WEIGHT,
  POSITIVE_RATING_ALPHA,
  type TasteCandidate,
  type TasteEvidence,
} from './taste-model';
import { HIGH_RATED_THRESHOLD, isHighRated, isValidPersonalRating } from './rating-rules';

export type DatedTasteEvidence = TasteEvidence & { ratedAt: string | Date };
export type RankingMetrics = {
  candidates: number;
  positives: number;
  precisionAt5: number;
  recallAt5: number;
  ndcgAt5: number;
  precisionAt10: number;
  recallAt10: number;
  ndcgAt10: number;
  pairwiseAccuracy: number | null;
  intraListDiversityAt10: number | null;
  franchiseConcentrationAt10: number | null;
};

export type CommunityAdjustmentEvaluation = { adjustment: number; metrics: RankingMetrics };

function timestamp(value: string | Date) {
  const result = value instanceof Date ? value : new Date(value);
  return Number.isFinite(result.getTime()) ? result.getTime() : null;
}

function independentGroup(item: TasteEvidence) {
  if (item.parentSeriesId) return `series:${item.parentSeriesId}`;
  if (item.collectionId) return `collection:${item.collectionId}`;
  if (item.groupId) return item.groupId;
  return `title:${item.mediaId}`;
}

export function chronologicalHoldout(items: readonly DatedTasteEvidence[], fraction = 0.2) {
  if (!(fraction > 0 && fraction < 0.5)) throw new RangeError('Holdout fraction must be between 0 and 0.5.');
  const dated = items.flatMap(item => {
    const at = timestamp(item.ratedAt);
    return at === null ? [] : [{ item, at }];
  }).sort((a, b) => a.at - b.at || a.item.mediaId.localeCompare(b.item.mediaId));
  const cutoffIndex = Math.max(1, Math.min(dated.length - 1, Math.floor(dated.length * (1 - fraction))));
  const cutoff = dated[cutoffIndex]?.at;
  if (cutoff === undefined) return { training: [], holdout: [] };
  return {
    training: dated.filter(row => row.at < cutoff).map(row => row.item),
    holdout: dated.filter(row => row.at >= cutoff).map(row => row.item),
  };
}

export function groupedChronologicalHoldout(items: readonly DatedTasteEvidence[], fraction = 0.2) {
  if (!(fraction > 0 && fraction < 0.5)) throw new RangeError('Holdout fraction must be between 0 and 0.5.');
  const groups = new Map<string, Array<{ item: DatedTasteEvidence; at: number }>>();
  for (const item of items) {
    const at = timestamp(item.ratedAt);
    if (at === null) continue;
    const key = independentGroup(item);
    groups.set(key, [...(groups.get(key) ?? []), { item, at }]);
  }
  const ordered = [...groups.values()].sort((a, b) => Math.max(...a.map(row => row.at)) - Math.max(...b.map(row => row.at)));
  const cutoff = Math.max(1, Math.min(ordered.length - 1, Math.floor(ordered.length * (1 - fraction))));
  return {
    training: ordered.slice(0, cutoff).flatMap(group => group.map(row => row.item)),
    holdout: ordered.slice(cutoff).flatMap(group => group.map(row => row.item)),
  };
}

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

function legacyRatingIntensityScores(training: readonly TasteEvidence[], candidates: readonly TasteEvidence[]) {
  const groupCounts = new Map<string, number>();
  for (const item of training) groupCounts.set(independentGroup(item), (groupCounts.get(independentGroup(item)) ?? 0) + 1);
  const weights = new Map(training.map(item => [item.mediaId, 1 / Math.sqrt(groupCounts.get(independentGroup(item)) ?? 1)]));
  const rated = training.filter(item => isValidPersonalRating(item.rating));
  const totalRatedWeight = rated.reduce((sum, item) => sum + (weights.get(item.mediaId) ?? 1), 0);
  const baseline = totalRatedWeight
    ? rated.reduce((sum, item) => sum + item.rating! * (weights.get(item.mediaId) ?? 1), 0) / totalRatedWeight
    : 0;
  const baselinePositiveRate = totalRatedWeight
    ? rated.filter(item => isHighRated(item.rating!)).reduce((sum, item) => sum + (weights.get(item.mediaId) ?? 1), 0) / totalRatedWeight
    : 0;
  const featureTraining = new Map<string, Array<{ item: TasteEvidence; weight: number }>>();
  for (const item of training) {
    for (const feature of classifyCinematicFeatures(item)) {
      const key = `${feature.dimension}:${feature.value.trim().toLocaleLowerCase('en-US')}`;
      featureTraining.set(key, [...(featureTraining.get(key) ?? []), { item, weight: weights.get(item.mediaId) ?? 1 }]);
    }
  }
  const strengths = new Map<string, { positive: number; negative: number }>();
  for (const [key, entries] of featureTraining) {
    const valid = entries.filter(entry => entry.item.rating !== null && Number.isFinite(entry.item.rating) &&
      entry.item.rating >= 1 && entry.item.rating <= 10);
    const ratedWeight = valid.reduce((sum, entry) => sum + entry.weight, 0);
    const average = ratedWeight ? valid.reduce((sum, entry) => sum + entry.item.rating! * entry.weight, 0) / ratedWeight : baseline;
    const adjustedAverage = ratedWeight ? (ratedWeight * average + 3 * baseline) / (ratedWeight + 3) : baseline;
    const affinity = clamp((adjustedAverage - baseline) / 3, -1, 1);
    const totalWeight = entries.reduce((sum, entry) => sum + entry.weight, 0);
    const positive = entries.filter(entry => isHighRated(entry.item.rating) || entry.item.favorite || entry.item.liked);
    const negative = entries.filter(entry => (entry.item.rating !== null && entry.item.rating <= 4) || entry.item.notInterested);
    const positiveSupport = positive.reduce((sum, entry) => {
      const rating = entry.item.rating;
      return sum + entry.weight * (isHighRated(rating) ? positiveRatingWeight(rating!) : 1);
    }, 0);
    const negativeSupport = negative.reduce((sum, entry) => sum + entry.weight, 0);
    const positiveShare = totalWeight ? positiveSupport / totalWeight : 0;
    const negativeShare = totalWeight ? negativeSupport / totalWeight : 0;
    const lift = clamp((positiveShare - baselinePositiveRate) / 0.3, -1, 1);
    const negativeLift = clamp((negativeShare - (1 - baselinePositiveRate)) / 0.3, -1, 1);
    strengths.set(key, {
      positive: 0.45 * Math.log1p(positiveSupport) / Math.log(13) + 0.3 * Math.max(0, affinity) + 0.25 * Math.max(0, lift),
      negative: 0.55 * Math.log1p(negativeSupport) / Math.log(13) + 0.3 * Math.max(0, -affinity) + 0.15 * Math.max(0, negativeLift),
    });
  }
  return candidates.map(candidate => {
    let score = 0;
    for (const feature of classifyCinematicFeatures(candidate)) {
      const key = `${feature.dimension}:${feature.value.trim().toLocaleLowerCase('en-US')}`;
      const strength = strengths.get(key);
      if (strength) score += strength.positive - 0.55 * strength.negative * Math.max(0, 1 - strength.positive);
    }
    return score;
  });
}

function gradedRelevance(rating: number | null) {
  return rating === null ? 0 : positiveRatingWeight(rating);
}

function rankingMetrics(items: readonly TasteEvidence[], scores: readonly number[]) {
  const ranked = items.map((item, index) => ({ item, score: scores[index] ?? 0 }))
    .sort((a, b) => b.score - a.score || a.item.mediaId.localeCompare(b.item.mediaId));
  const positives = items.filter(item => gradedRelevance(item.rating) > 0).length;
  const precisionRecallNdcg = (k: number) => {
    const top = ranked.slice(0, k);
    const positiveHits = top.filter(entry => gradedRelevance(entry.item.rating) > 0).length;
    const dcg = top.reduce((sum, entry, index) => sum + gradedRelevance(entry.item.rating) / Math.log2(index + 2), 0);
    const ideal = [...items].map(item => gradedRelevance(item.rating)).sort((a, b) => b - a).slice(0, k)
      .reduce((sum, relevance, index) => sum + relevance / Math.log2(index + 2), 0);
    return {
      precision: top.length ? positiveHits / top.length : 0,
      recall: positives ? positiveHits / positives : 0,
      ndcg: ideal ? dcg / ideal : 0,
    };
  };
  const top = ranked.slice(0, 10);
  const featureSets = top.map(entry => new Set(classifyCinematicFeatures(entry.item)
    .map(feature => `${feature.dimension}:${feature.value.toLocaleLowerCase('en-US')}`)));
  let distance = 0;
  let pairs = 0;
  for (let left = 0; left < featureSets.length; left += 1) {
    for (let right = left + 1; right < featureSets.length; right += 1) {
      const union = new Set([...featureSets[left], ...featureSets[right]]);
      const overlap = [...featureSets[left]].filter(value => featureSets[right].has(value)).length;
      distance += union.size ? 1 - overlap / union.size : 0;
      pairs += 1;
    }
  }
  const groups = new Map<string, number>();
  for (const entry of top) groups.set(independentGroup(entry.item), (groups.get(independentGroup(entry.item)) ?? 0) + 1);
  const low = items.filter(item => item.rating !== null && item.rating <= HIGH_RATED_THRESHOLD);
  const high = items.filter(item => isHighRated(item.rating));
  let wins = 0;
  let comparisons = 0;
  for (const positive of high) {
    const positiveScore = scores[items.indexOf(positive)] ?? 0;
    for (const other of low) {
      const otherScore = scores[items.indexOf(other)] ?? 0;
      wins += positiveScore > otherScore ? 1 : positiveScore === otherScore ? 0.5 : 0;
      comparisons += 1;
    }
  }
  const at5 = precisionRecallNdcg(5);
  const at10 = precisionRecallNdcg(10);
  return {
    candidates: items.length,
    positives,
    precisionAt5: at5.precision,
    recallAt5: at5.recall,
    ndcgAt5: at5.ndcg,
    precisionAt10: at10.precision,
    recallAt10: at10.recall,
    ndcgAt10: at10.ndcg,
    pairwiseAccuracy: comparisons ? wins / comparisons : null,
    intraListDiversityAt10: pairs ? distance / pairs : null,
    franchiseConcentrationAt10: top.length ? Math.max(...groups.values(), 0) / top.length : null,
  } satisfies RankingMetrics;
}

export function evaluateHeldoutRatings(
  training: readonly TasteEvidence[],
  holdout: readonly TasteEvidence[],
  alphas: readonly number[] = [0, 0.05, 0.1, 0.15, 0.2],
  prior = 0.5,
  specificityDamping = DEFAULT_SPECIFICITY_DAMPING,
  complementaryProviderWeight = DEFAULT_COMPLEMENTARY_PROVIDER_WEIGHT,
  communityAdjustments: readonly number[] = [0, 0.05, 0.1, 0.15, 0.2],
) {
  const candidates = holdout.filter(item => isValidPersonalRating(item.rating));
  const legacy = rankingMetrics(candidates, legacyRatingIntensityScores(training, candidates));
  const quantityFirst = alphas.map(alpha => {
    const profile = buildTasteProfile(training, prior, alpha, specificityDamping, complementaryProviderWeight);
    const scores = candidates.map(candidate => scoreTasteCandidate(profile, candidate as TasteCandidate).score);
    return { alpha, metrics: rankingMetrics(candidates, scores) };
  });
  const communityRelative: CommunityAdjustmentEvaluation[] = communityAdjustments.map(adjustment => {
    const profile = buildTasteProfile(training, prior, POSITIVE_RATING_ALPHA, specificityDamping,
      complementaryProviderWeight, adjustment);
    const scores = candidates.map(candidate => scoreTasteCandidate(profile, candidate as TasteCandidate).score);
    return { adjustment, metrics: rankingMetrics(candidates, scores) };
  });
  return { legacyRatingIntensity: legacy, quantityFirst, communityRelative };
}
