import { describe, expect, it } from 'vitest';
import { requestWatchmodeSources } from './watchmode';

describe('Watchmode sources', () => {
  it('uses the server header, normalizes source rows, and drops third-party image fields', async () => {
    let requestedUrl = '';
    let requestedKey = '';
    const fetcher = async (input: RequestInfo | URL, init?: RequestInit) => {
      requestedUrl = String(input);
      requestedKey = new Headers(init?.headers).get('X-API-Key') ?? '';
      return Response.json([{ source_id: 3, name: 'Example', type: 'sub', region: 'DE',
        web_url: 'https://service.example/title', format: 'HD', price: null,
        poster_url: 'https://image.example/poster.jpg' }], { headers: { 'X-Account-Quota': '2500', 'X-Account-Quota-Used': '11' } });
    };

    const result = await requestWatchmodeSources('tt0133093', 'server-only-key', fetcher);

    expect(result.status).toBe('success');
    if (result.status !== 'success') return;
    expect(requestedUrl).toContain('/v1/title/tt0133093/sources/');
    expect(requestedKey).toBe('server-only-key');
    expect(result.value.sources).toEqual([{
      sourceId: 3, name: 'Example', type: 'sub', region: 'DE',
      webUrl: 'https://service.example/title', format: 'HD', price: null, seasons: null, episodes: null,
    }]);
    expect(result.value.quotaUsed).toBe(11);
    expect(JSON.stringify(result.value)).not.toContain('image.example');
  });

  it('does not make a request without a key and rejects unsafe external links', async () => {
    let called = false;
    const fetcher = async () => { called = true; return Response.json([]); };
    await expect(requestWatchmodeSources('tt0133093', undefined, fetcher)).resolves.toMatchObject({
      status: 'authentication_required',
    });
    const result = await requestWatchmodeSources('tt0133093', 'key', async () => Response.json([
      { source_id: 4, name: 'Bad', type: 'sub', region: 'DE', web_url: 'javascript:alert(1)' },
    ]));
    expect(called).toBe(false);
    expect(result).toMatchObject({ status: 'success', value: { sources: [] } });
  });

  it('preserves rate-limit retry information', async () => {
    const result = await requestWatchmodeSources('tt0133093', 'key', async () =>
      new Response(null, { status: 429, headers: { 'Retry-After': '20' } }));
    expect(result).toMatchObject({ status: 'rate_limited', retryAfterMs: 20_000 });
  });
});
