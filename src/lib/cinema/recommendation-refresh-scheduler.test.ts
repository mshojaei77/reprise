import { afterEach, describe, expect, it, vi } from 'vitest';
import { createRecommendationRefreshScheduler } from './recommendation-refresh-scheduler';

afterEach(() => {
  vi.useRealTimers();
});

describe('recommendation refresh scheduler', () => {
  it('coalesces repeated requests for the same profile', async () => {
    vi.useFakeTimers();
    const refresh = vi.fn(async () => {});
    const schedule = createRecommendationRefreshScheduler(refresh, 250, 30_000);

    schedule('profile-a', 'revision-1');
    schedule('profile-a', 'revision-1');

    await vi.advanceTimersByTimeAsync(250);

    expect(refresh).toHaveBeenCalledTimes(1);
    expect(refresh).toHaveBeenCalledWith('profile-a', 'revision-1');
  });

  it('queues one follow-up when a mutation arrives during an active refresh', async () => {
    vi.useFakeTimers();
    let releaseFirst!: () => void;
    let active = 0;
    let maximumActive = 0;
    const refresh = vi.fn(async () => {
      active++;
      maximumActive = Math.max(maximumActive, active);
      if (refresh.mock.calls.length === 1) {
        await new Promise<void>(resolve => { releaseFirst = resolve; });
      }
      active--;
    });
    const schedule = createRecommendationRefreshScheduler(refresh, 250, 30_000);

    schedule('profile-a');
    await vi.advanceTimersByTimeAsync(250);
    schedule('profile-a', undefined, true);
    schedule('profile-a', undefined, true);

    expect(refresh).toHaveBeenCalledTimes(1);
    releaseFirst();
    await vi.advanceTimersByTimeAsync(250);

    expect(refresh).toHaveBeenCalledTimes(2);
    expect(maximumActive).toBe(1);
  });
});
