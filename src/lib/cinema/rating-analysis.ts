export type RatedTitle = {
  rating: number | null;
  ratedAt: Date | null;
  genres: string[];
};

export type GenreRatingProfile = {
  genre: string;
  count: number;
  average: number;
  high: number;
  low: number;
};

export type RatingFeatureProfile = {
  feature: string;
  count: number;
  average: number;
  adjustedAverage: number;
  affinity: number;
  high: number;
  low: number;
};

function rounded(value: number): number {
  return Math.round(value * 100) / 100;
}

const placeholderFeatures = new Set(['n/a', 'na', 'unknown', 'not available', 'undefined', 'null']);

export function usableFeature(value: string): boolean {
  const normalized = value.trim().toLowerCase();
  return normalized.length > 0 && !placeholderFeatures.has(normalized);
}

export function genreRatingProfile(
  titles: readonly RatedTitle[],
  minSampleSize = 3,
): GenreRatingProfile[] {
  if (!Number.isInteger(minSampleSize) || minSampleSize < 1) {
    throw new RangeError('Minimum sample size must be a positive integer.');
  }

  const grouped = new Map<string, number[]>();
  for (const title of titles) {
    if (!isValidPersonalRating(title.rating)) continue;
    for (const genre of new Set(title.genres.map(value => value.trim()).filter(usableFeature))) {
      const ratings = grouped.get(genre) ?? [];
      ratings.push(title.rating);
      grouped.set(genre, ratings);
    }
  }

  return [...grouped.entries()]
    .map(([genre, ratings]) => ({
      genre,
      count: ratings.length,
      average: rounded(ratings.reduce((sum, rating) => sum + rating, 0) / ratings.length),
      high: ratings.filter(rating => rating > HIGH_RATED_THRESHOLD).length,
      low: ratings.filter(rating => rating <= 4).length,
    }))
    .filter(profile => profile.count >= minSampleSize)
    .sort((left, right) =>
      right.count - left.count || right.average - left.average || left.genre.localeCompare(right.genre),
    );
}

export function ratingFeatureProfile(
  titles: readonly { rating: number | null; features: readonly string[] }[],
  minSampleSize = 3,
  priorWeight = 3,
): RatingFeatureProfile[] {
  if (!Number.isInteger(minSampleSize) || minSampleSize < 1) {
    throw new RangeError('Minimum sample size must be a positive integer.');
  }
  if (!Number.isFinite(priorWeight) || priorWeight < 0) {
    throw new RangeError('Prior weight must be nonnegative.');
  }

  const allRatings = titles.flatMap(title => isValidPersonalRating(title.rating) ? [title.rating] : []);
  if (!allRatings.length) return [];
  const baseline = allRatings.reduce((sum, rating) => sum + rating, 0) / allRatings.length;
  const grouped = new Map<string, number[]>();
  for (const title of titles) {
    if (!isValidPersonalRating(title.rating)) continue;
    for (const feature of new Set(title.features.map(value => value.trim()).filter(usableFeature))) {
      const ratings = grouped.get(feature) ?? [];
      ratings.push(title.rating);
      grouped.set(feature, ratings);
    }
  }

  return [...grouped.entries()]
    .filter(([, ratings]) => ratings.length >= minSampleSize)
    .map(([feature, ratings]) => {
      const sum = ratings.reduce((total, rating) => total + rating, 0);
      const average = sum / ratings.length;
      const adjustedAverage = (sum + baseline * priorWeight) / (ratings.length + priorWeight);
      return {
        feature,
        count: ratings.length,
        average: rounded(average),
        adjustedAverage: rounded(adjustedAverage),
        affinity: rounded(adjustedAverage - baseline),
        high: ratings.filter(rating => rating > HIGH_RATED_THRESHOLD).length,
        low: ratings.filter(rating => rating <= 4).length,
      };
    })
    .sort((left, right) =>
      right.affinity - left.affinity || right.count - left.count || left.feature.localeCompare(right.feature),
    );
}

export function ratingDistribution(titles: readonly RatedTitle[]): Array<[string, number]> {
  const counts = Array.from({ length: 10 }, () => 0);
  for (const title of titles) {
    if (isValidPersonalRating(title.rating)) {
      counts[Math.min(9, Math.round(title.rating) - 1)] += 1;
    }
  }
  return counts.map((count, index) => [String(index + 1), count]);
}

export type RatingTimelineRange = '12m' | '24m' | 'all';

export function ratingTimeline(
  titles: readonly RatedTitle[],
  range: RatingTimelineRange = 'all',
  now = new Date(),
): Array<{
  month: string;
  count: number;
  average: number | null;
}> {
  const grouped = new Map<string, number[]>();
  const monthIndexes: number[] = [];
  for (const title of titles) {
    if (!isValidPersonalRating(title.rating) || !title.ratedAt || Number.isNaN(title.ratedAt.getTime())) continue;
    const month = `${title.ratedAt.getUTCFullYear()}-${String(title.ratedAt.getUTCMonth() + 1).padStart(2, '0')}`;
    const ratings = grouped.get(month) ?? [];
    ratings.push(title.rating);
    grouped.set(month, ratings);
    monthIndexes.push(title.ratedAt.getUTCFullYear() * 12 + title.ratedAt.getUTCMonth());
  }

  const currentIndex = now.getUTCFullYear() * 12 + now.getUTCMonth();
  const windowSize = range === '12m' ? 12 : range === '24m' ? 24 : null;
  const startIndex = windowSize
    ? currentIndex - windowSize + 1
    : monthIndexes.length ? Math.min(...monthIndexes) : currentIndex + 1;
  const endIndex = currentIndex;

  if (startIndex > endIndex) return [];
  return Array.from({ length: endIndex - startIndex + 1 }, (_, offset) => {
    const index = startIndex + offset;
    const year = Math.floor(index / 12);
    const monthNumber = index % 12 + 1;
    const month = `${year}-${String(monthNumber).padStart(2, '0')}`;
    const ratings = grouped.get(month) ?? [];
    return {
      month,
      count: ratings.length,
      average: ratings.length ? rounded(ratings.reduce((sum, rating) => sum + rating, 0) / ratings.length) : null,
    };
  });
}
import { HIGH_RATED_THRESHOLD, isValidPersonalRating } from './rating-rules';
