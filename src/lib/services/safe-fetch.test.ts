import { EventEmitter } from 'node:events';
import { afterEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  lookup: vi.fn(),
  request: vi.fn(),
}));

vi.mock('node:dns/promises', () => ({ lookup: mocks.lookup }));
vi.mock('node:https', () => ({ request: mocks.request }));

import { safeFetch } from './safe-fetch';

class MockRequest extends EventEmitter {
  setTimeout() {}
  end() {}
  destroy(error?: Error) {
    if (error) queueMicrotask(() => this.emit('error', error));
    return this;
  }
}

afterEach(() => {
  vi.clearAllMocks();
});

describe('safeFetch', () => {
  it('preserves an AbortSignal timeout reason for callers', async () => {
    const request = new MockRequest();
    mocks.lookup.mockResolvedValue([{ address: '1.1.1.1', family: 4 }]);
    mocks.request.mockReturnValue(request);
    const controller = new AbortController();
    const timeout = new Error('The operation was aborted due to timeout');
    timeout.name = 'TimeoutError';
    controller.abort(timeout);

    await expect(safeFetch(
      'https://image.tmdb.org/t/p/w500/watchify-timeout-test.jpg',
      { signal: controller.signal },
      ['image.tmdb.org'],
    )).rejects.toMatchObject({ name: 'TimeoutError' });
  });
});
