export const HIGH_RATED_THRESHOLD = 6.9;

export type TitleRatingKind = 'movie' | 'series';
export type ViewingClassification = 'watched' | 'finished' | 'dropped' | 'watching' | 'maybe-later';
export type RatingRequirement = 'required' | 'low-1-4' | null;

export function isValidPersonalRating(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 1 && value <= 10;
}

export function parsePersonalRating(value: unknown): number | null {
  if (typeof value !== 'string' || value.trim() === '') return null;
  const parsed = Number(value);
  return isValidPersonalRating(parsed) ? parsed : null;
}

export function isHighRated(rating: number | null | undefined): boolean {
  return isValidPersonalRating(rating) && rating > HIGH_RATED_THRESHOLD;
}

export function positiveRatingWeight(rating: number, alpha = 0.1): number {
  if (!Number.isFinite(alpha) || alpha < 0 || alpha > 0.2) {
    throw new RangeError('Positive rating alpha must be between 0 and 0.2.');
  }
  if (!isValidPersonalRating(rating) || !isHighRated(rating)) return 0;
  return Math.round((1 + alpha * Math.max(0, rating - 7)) * 1000) / 1000;
}

export function ratingRequirement(
  kind: TitleRatingKind,
  classification: ViewingClassification,
): RatingRequirement {
  if (kind === 'series' && classification === 'dropped') return 'low-1-4';
  if (classification === 'watched' || classification === 'finished') return 'required';
  return null;
}

export function ratingSatisfiesRequirement(
  rating: number | null | undefined,
  requirement: RatingRequirement,
): boolean {
  if (!requirement) return true;
  if (!isValidPersonalRating(rating)) return false;
  return requirement !== 'low-1-4' || rating <= 4;
}
