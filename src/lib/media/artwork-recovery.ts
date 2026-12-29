export type ArtworkJobState =
  | 'not_requested'
  | 'pending'
  | 'downloading'
  | 'available'
  | 'temporarily_failed'
  | 'provider_unavailable'
  | 'not_found'
  | 'corrupted'
  | 'authentication_required'
  | 'permission_required';

export type ArtworkAssetType = 'poster' | 'backdrop' | 'portrait' | 'logo' | 'story' | 'episode' | 'unknown';

export type ArtworkProviderHealth =
  | 'healthy'
  | 'degraded'
  | 'unavailable'
  | 'authentication_required'
  | 'rate_limited'
  | 'permission_required';

export function providerRecovered(previous: ArtworkProviderHealth | null | undefined, current: ArtworkProviderHealth) {
  return previous !== 'healthy' && current === 'healthy';
}

export function shouldRequeueArtworkJob(
  status: ArtworkJobState,
  nextAttemptAt: number,
  providerHealth: ArtworkProviderHealth,
  now = Date.now(),
  manual = false,
) {
  if (status === 'available' || status === 'permission_required') return false;
  if (status === 'pending' || status === 'downloading') return false;
  if (status === 'authentication_required') return providerHealth === 'healthy';
  if (manual) return true;
  if (status === 'not_requested') return nextAttemptAt <= now;
  if (status === 'provider_unavailable') return providerHealth === 'healthy';
  if (status === 'temporarily_failed' || status === 'corrupted') return providerHealth === 'healthy' || nextAttemptAt <= now;
  return nextAttemptAt <= now;
}

export function classifyArtworkFailure(input: {
  httpStatus?: number;
  errorCode?: string;
  permissionRequired?: boolean;
  providerHealthy?: boolean;
}): ArtworkJobState {
  if (input.permissionRequired || input.httpStatus === 451) return 'permission_required';
  if (input.httpStatus === 401) return 'authentication_required';
  if (input.httpStatus === 403) return 'permission_required';
  if (input.httpStatus === 404) return 'not_found';
  if (['corrupted_image', 'invalid_image_content', 'unsupported_content_type', 'empty_response'].includes(input.errorCode ?? '')) {
    return 'corrupted';
  }
  if (input.providerHealthy === false) return 'provider_unavailable';
  return 'temporarily_failed';
}

export function artworkRetryDelayMs(attempt: number, retryAfterMs = 0, maxDelayMs = 60 * 60 * 1000) {
  const safeAttempt = Number.isFinite(attempt) ? Math.max(0, Math.min(20, Math.trunc(attempt))) : 0;
  const exponential = Math.min(maxDelayMs, 1000 * 2 ** safeAttempt);
  const requested = Number.isFinite(retryAfterMs) ? Math.max(0, retryAfterMs) : 0;
  return Math.min(maxDelayMs, Math.max(exponential, requested));
}

export const safeImageRetryDelaysMs = [5000, 15_000, 30_000, 60_000, 120_000] as const;
export const safeImageRetryLimit = 20;

export function safeImageRetryDelayMs(attempt: number) {
  const index = Number.isFinite(attempt) ? Math.max(0, Math.trunc(attempt)) : 0;
  return safeImageRetryDelaysMs[index] ?? 5 * 60 * 1000;
}
