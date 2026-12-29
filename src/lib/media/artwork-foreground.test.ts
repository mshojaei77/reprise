import { describe, expect, it } from 'vitest';
import { foregroundArtworkLookup } from './artwork-foreground';

describe('foreground artwork lookup', () => {
  it('serves a cold acquisition without waiting for cache reconciliation', async () => {
    const reconciliationFinished = false;
    let acquireCalled = false;

    const result = await foregroundArtworkLookup({
      reconcile: () => new Promise<void>(() => {}),
      lookup: async () => null,
      acquire: async () => {
        acquireCalled = true;
        return 'fresh artwork';
      },
    });

    expect(result).toBe('fresh artwork');
    expect(acquireCalled).toBe(true);
    expect(reconciliationFinished).toBe(false);
  });

  it('returns a local hit without acquiring from a provider', async () => {
    let acquireCalled = false;
    const result = await foregroundArtworkLookup({
      reconcile: async () => {},
      lookup: async () => 'cached artwork',
      acquire: async () => {
        acquireCalled = true;
        return 'fresh artwork';
      },
    });

    expect(result).toBe('cached artwork');
    expect(acquireCalled).toBe(false);
  });
});
