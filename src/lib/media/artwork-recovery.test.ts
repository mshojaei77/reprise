import { describe, expect, it } from 'vitest';
import {
  artworkRetryDelayMs,
  classifyArtworkFailure,
  providerRecovered,
  safeImageRetryDelaysMs,
  safeImageRetryDelayMs,
  safeImageRetryLimit,
  shouldRequeueArtworkJob,
} from './artwork-recovery';

describe('artwork recovery policy', () => {
  it('requeues temporary and provider failures as soon as the provider is healthy', () => {
    expect(shouldRequeueArtworkJob('not_requested', 0, 'healthy', 1)).toBe(true);
    expect(shouldRequeueArtworkJob('pending', 0, 'healthy', 1, true)).toBe(false);
    expect(shouldRequeueArtworkJob('downloading', 0, 'healthy', 1, true)).toBe(false);
    expect(shouldRequeueArtworkJob('temporarily_failed', 60_000, 'healthy', 0)).toBe(true);
    expect(shouldRequeueArtworkJob('provider_unavailable', 60_000, 'healthy', 0)).toBe(true);
    expect(shouldRequeueArtworkJob('authentication_required', 60_000, 'healthy', 0)).toBe(true);
    expect(shouldRequeueArtworkJob('authentication_required', 0, 'authentication_required', 1, true)).toBe(false);
  });

  it('honors negative-cache expiry and never auto-retries a permission block', () => {
    expect(shouldRequeueArtworkJob('not_found', 60_000, 'healthy', 0)).toBe(false);
    expect(shouldRequeueArtworkJob('not_found', 0, 'healthy', 1)).toBe(true);
    expect(shouldRequeueArtworkJob('corrupted', 60_000, 'healthy', 0)).toBe(true);
    expect(shouldRequeueArtworkJob('permission_required', 0, 'healthy', 1, true)).toBe(false);
  });

  it('distinguishes missing, corrupt, authentication, and temporary upstream responses', () => {
    expect(classifyArtworkFailure({ httpStatus: 404 })).toBe('not_found');
    expect(classifyArtworkFailure({ httpStatus: 401 })).toBe('authentication_required');
    expect(classifyArtworkFailure({ httpStatus: 403, permissionRequired: true })).toBe('permission_required');
    expect(classifyArtworkFailure({ errorCode: 'invalid_image_content' })).toBe('corrupted');
    expect(classifyArtworkFailure({ errorCode: 'ETIMEDOUT', providerHealthy: false })).toBe('provider_unavailable');
    expect(classifyArtworkFailure({ errorCode: 'ETIMEDOUT', providerHealthy: true })).toBe('temporarily_failed');
  });

  it('caps retry delays and recognizes a healthy transition', () => {
    expect(artworkRetryDelayMs(1)).toBe(2000);
    expect(artworkRetryDelayMs(15)).toBe(60 * 60 * 1000);
    expect(artworkRetryDelayMs(1, 120_000)).toBe(120_000);
    expect(artworkRetryDelayMs(1, 24 * 60 * 60 * 1000)).toBe(60 * 60 * 1000);
    expect(providerRecovered('unavailable', 'healthy')).toBe(true);
    expect(providerRecovered('healthy', 'healthy')).toBe(false);
    expect(safeImageRetryDelaysMs).toEqual([5000, 15_000, 30_000, 60_000, 120_000]);
    expect(safeImageRetryDelayMs(0)).toBe(5000);
    expect(safeImageRetryDelayMs(4)).toBe(120_000);
    expect(safeImageRetryDelayMs(5)).toBe(5 * 60 * 1000);
    expect(safeImageRetryDelayMs(100)).toBe(5 * 60 * 1000);
    expect(safeImageRetryLimit).toBe(20);
  });
});
