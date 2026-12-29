import { describe, expect, it } from 'vitest';
import { mapWithConcurrency } from './async';

describe('mapWithConcurrency', () => {
  it('keeps result order while respecting the concurrency limit', async () => {
    let active = 0;
    let peak = 0;

    const result = await mapWithConcurrency([1, 2, 3, 4, 5], 2, async (value) => {
      active += 1;
      peak = Math.max(peak, active);
      await Promise.resolve();
      active -= 1;
      return value * 2;
    });

    expect(result).toEqual([2, 4, 6, 8, 10]);
    expect(peak).toBe(2);
  });

  it('rejects invalid limits and returns an empty result for no inputs', async () => {
    await expect(mapWithConcurrency([], 1, async (value) => value)).resolves.toEqual([]);
    await expect(mapWithConcurrency([1], 0, async (value) => value)).rejects.toThrow(
      'Concurrency must be a positive integer',
    );
  });
});
