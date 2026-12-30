import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import sharp from 'sharp';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { safeFetch } from '../services/safe-fetch';

vi.mock('../services/safe-fetch', () => ({ safeFetch: vi.fn() }));
vi.mock('../db/connection', () => ({ getDatabase: vi.fn(() => undefined) }));

describe('artwork demand cache', () => {
  afterEach(() => {
    delete process.env.REPRISE_ASSET_DIR;
    delete process.env.REPRISE_TMDB_ARTWORK_CACHE_ALLOWED;
    delete process.env.REPRISE_ARTWORK_DELIVERY_CACHE_WRITE;
    vi.resetModules();
    vi.clearAllMocks();
  });

  it('retrieves permitted TMDB artwork without persisting it when caching is disabled', async () => {
    const root = await mkdtemp(join(tmpdir(), 'watchify-artwork-'));
    try {
      process.env.REPRISE_ASSET_DIR = root;
      process.env.REPRISE_TMDB_ARTWORK_CACHE_ALLOWED = 'false';
      const image = await sharp({
        create: { width: 8, height: 8, channels: 3, background: { r: 24, g: 96, b: 168 } },
      }).png().toBuffer();
      vi.mocked(safeFetch).mockResolvedValue(new Response(image, {
        status: 200,
        headers: { 'content-type': 'image/png' },
      }));

      const { deliver } = await import('./demand-cache');
      const source = 'https://image.tmdb.org/t/p/w500/watchify-cache-disabled-fixture.png';
      const result = await deliver(source, source, 320, 1);

      expect(result?.type).toBe('image/webp');
      expect(result?.bytes.length).toBeGreaterThan(0);
      expect(safeFetch).toHaveBeenCalledOnce();
      await expect(readdir(root)).resolves.toEqual([]);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it('serves a warm in-memory variant without rewriting the read-only delivery manifest', async () => {
    const root = await mkdtemp(join(tmpdir(), 'watchify-artwork-'));
    try {
      process.env.REPRISE_ASSET_DIR = root;
      process.env.REPRISE_TMDB_ARTWORK_CACHE_ALLOWED = 'true';
      process.env.REPRISE_ARTWORK_DELIVERY_CACHE_WRITE = 'false';
      const image = await sharp({
        create: { width: 8, height: 8, channels: 3, background: { r: 168, g: 96, b: 24 } },
      }).png().toBuffer();
      vi.mocked(safeFetch).mockResolvedValue(new Response(image, {
        status: 200,
        headers: { 'content-type': 'image/png' },
      }));

      const { cacheStats, configureCache, deliver } = await import('./demand-cache');
      const source = 'https://image.tmdb.org/t/p/w500/watchify-read-only-cache-fixture.png';
      const first = await deliver(source, source, 320, 1);
      const second = await deliver(source, source, 320, 1);

      expect(first?.type).toBe('image/webp');
      expect(second?.digest).toBe(first?.digest);
      expect(safeFetch).toHaveBeenCalledOnce();
      await expect(configureCache('1024')).resolves.toBeUndefined();
      await expect(cacheStats()).resolves.toMatchObject({ readOnly: true });
      await expect(readdir(root)).resolves.toEqual([]);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it('serves a persisted variant without contacting the provider after a process restart', async () => {
    const root = await mkdtemp(join(tmpdir(), 'watchify-artwork-'));
    try {
      process.env.REPRISE_ASSET_DIR = root;
      process.env.REPRISE_TMDB_ARTWORK_CACHE_ALLOWED = 'true';
      process.env.REPRISE_ARTWORK_DELIVERY_CACHE_WRITE = 'false';
      const source = 'https://image.tmdb.org/t/p/w500/watchify-persisted-variant-fixture.png';
      const key = createHash('sha256').update(`${source}#webp-v2-320`).digest('hex');
      const bytes = await sharp({
        create: { width: 8, height: 8, channels: 3, background: { r: 64, g: 168, b: 96 } },
      }).webp().toBuffer();
      await writeFile(join(root, key), bytes);
      await writeFile(join(root, '.delivery-v2.json'), JSON.stringify({
        limit: 1024 * 1024,
        paused: false,
        reservedBytes: 0,
        reservedFiles: 0,
        entries: { [key]: {
          source, bytes: bytes.length, used: Date.now(), hits: 1,
          expires: Date.now() + 24 * 60 * 60 * 1000,
          digest: createHash('sha256').update(bytes).digest('hex'),
        } },
      }));
      vi.mocked(safeFetch).mockRejectedValue(new Error('offline_fixture'));

      const { deliver } = await import('./demand-cache');
      const result = await deliver(source, source, 320, 1);

      expect(result?.bytes).toEqual(bytes);
      expect(result?.type).toBe('image/webp');
      expect(safeFetch).not.toHaveBeenCalled();
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it('serves the foreground image but skips a cache write while the background worker holds the shared writer lock', async () => {
    const root = await mkdtemp(join(tmpdir(), 'watchify-artwork-'));
    try {
      process.env.REPRISE_ASSET_DIR = root;
      process.env.REPRISE_TMDB_ARTWORK_CACHE_ALLOWED = 'true';
      process.env.REPRISE_ARTWORK_DELIVERY_CACHE_WRITE = 'true';
      const image = await sharp({
        create: { width: 8, height: 8, channels: 3, background: { r: 32, g: 128, b: 200 } },
      }).png().toBuffer();
      vi.mocked(safeFetch).mockResolvedValue(new Response(image, {
        status: 200,
        headers: { 'content-type': 'image/png' },
      }));
      const database = await import('../db/connection');
      vi.mocked(database.getDatabase).mockReturnValue({
        transaction: async (work: (tx: { execute: () => Promise<{ rows: Array<{ locked: boolean }> }> }) => Promise<unknown>) =>
          work({ execute: async () => ({ rows: [{ locked: false }] }) }),
      } as unknown as ReturnType<typeof database.getDatabase>);

      const { deliver } = await import('./demand-cache');
      const source = 'https://image.tmdb.org/t/p/w500/watchify-worker-lock-fixture.png';
      const result = await deliver(source, source, 320, 1);
      await new Promise(resolve => setTimeout(resolve, 30));

      expect(result?.type).toBe('image/webp');
      expect(safeFetch).toHaveBeenCalledOnce();
      expect(await readdir(root)).toEqual([]);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it('reloads a shared delivery index changed by the authorized cache worker', async () => {
    const root = await mkdtemp(join(tmpdir(), 'watchify-artwork-'));
    try {
      process.env.REPRISE_ASSET_DIR = root;
      process.env.REPRISE_ARTWORK_DELIVERY_CACHE_WRITE = 'false';
      const sourceA = 'https://image.tmdb.org/t/p/w500/watchify-worker-index-a.png';
      const sourceB = 'https://image.tmdb.org/t/p/w500/watchify-worker-index-b.png';
      const entry = (source: string, bytes: number) => ({
        source, bytes, used: Date.now(), hits: 0, expires: Date.now() + 60_000, digest: 'a'.repeat(64),
      });
      await writeFile(join(root, '.delivery-v2.json'), JSON.stringify({
        limit: 1024 * 1024, paused: false, entries: { [createHash('sha256').update(sourceA).digest('hex')]: entry(sourceA, 100) },
      }));

      const { cacheStats } = await import('./demand-cache');
      expect(await cacheStats()).toMatchObject({ files: 1, usage: 100 });
      await new Promise(resolve => setTimeout(resolve, 20));
      await writeFile(join(root, '.delivery-v2.json'), JSON.stringify({
        limit: 1024 * 1024, paused: false, entries: {
          [createHash('sha256').update(sourceA).digest('hex')]: entry(sourceA, 100),
          [createHash('sha256').update(sourceB).digest('hex')]: entry(sourceB, 250),
        },
      }));

      expect(await cacheStats()).toMatchObject({ files: 2, usage: 350 });
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it('distinguishes a confirmed upstream 404 from a transient delivery failure', async () => {
    const root = await mkdtemp(join(tmpdir(), 'watchify-artwork-'));
    try {
      process.env.REPRISE_ASSET_DIR = root;
      process.env.REPRISE_TMDB_ARTWORK_CACHE_ALLOWED = 'true';
      vi.mocked(safeFetch).mockResolvedValue(new Response(null, { status: 404 }));

      const { artworkDeliveryFailure, deliver } = await import('./demand-cache');
      const source = 'https://image.tmdb.org/t/p/w500/watchify-missing-fixture.png';

      await expect(deliver(source, source, 320, 1)).resolves.toBeNull();
      expect(artworkDeliveryFailure(source, 320)).toMatchObject({
        status: 404,
        code: 'upstream_not_found',
        retryAfter: 0,
      });
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it('keeps network timeouts distinguishable from provider not-found responses', async () => {
    const root = await mkdtemp(join(tmpdir(), 'watchify-artwork-'));
    try {
      process.env.REPRISE_ASSET_DIR = root;
      process.env.REPRISE_TMDB_ARTWORK_CACHE_ALLOWED = 'true';
      const timeout = new Error('The operation was aborted due to timeout');
      timeout.name = 'TimeoutError';
      vi.mocked(safeFetch).mockRejectedValue(timeout);

      const { artworkDeliveryFailure, deliver } = await import('./demand-cache');
      const source = 'https://image.tmdb.org/t/p/w500/watchify-timeout-fixture.png';

      await expect(deliver(source, source, 320, 1)).resolves.toBeNull();
      expect(artworkDeliveryFailure(source, 320)).toMatchObject({
        status: 503,
        code: 'upstream_timeout',
        retryAfter: 5,
      });
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it('preserves the SSRF DNS rejection as a distinct transient failure', async () => {
    const root = await mkdtemp(join(tmpdir(), 'watchify-artwork-'));
    try {
      process.env.REPRISE_ASSET_DIR = root;
      process.env.REPRISE_TMDB_ARTWORK_CACHE_ALLOWED = 'true';
      vi.mocked(safeFetch).mockRejectedValue(new Error('upstream_dns_not_public'));

      const { artworkDeliveryFailure, deliver } = await import('./demand-cache');
      const source = 'https://image.tmdb.org/t/p/w500/watchify-private-dns-fixture.png';

      await expect(deliver(source, source, 320, 1)).resolves.toBeNull();
      expect(artworkDeliveryFailure(source, 320)).toMatchObject({
        status: 503,
        code: 'upstream_dns_not_public',
        retryAfter: 5,
      });
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});
