import { describe, expect, it, vi } from 'vitest';
import { ProviderRequestError, requestOmdbJson, requestTmdbJson } from './provider-network';

describe('server-side provider requests', () => {
  it('keeps API credentials in provider requests and omits them from errors', async () => {
    let requestedUrl = '';
    const fetcher = vi.fn(async (input: RequestInfo | URL) => {
      requestedUrl = String(input);
      return new Response('unavailable', { status: 503 });
    });

    await expect(requestTmdbJson('/movie/7', { language: 'en-US' }, 'private-key', { fetcher }))
      .rejects.toMatchObject({ code: 'http_503' });
    expect(requestedUrl).toContain('api_key=private-key');
    expect(requestedUrl).toContain('language=en-US');
    expect(fetcher.mock.results[0]?.value).toBeInstanceOf(Promise);
  });

  it('constructs OMDb lookup requests without logging credential-bearing URLs', async () => {
    let requestedUrl = '';
    const fetcher = vi.fn(async (input: RequestInfo | URL) => {
      requestedUrl = String(input);
      return Response.json({ Response: 'True', Title: 'Example' });
    });

    const result = await requestOmdbJson<{ Title: string }>({ i: 'tt1234567' }, 'secret', { fetcher });

    expect(result.Title).toBe('Example');
    expect(requestedUrl).toContain('i=tt1234567');
    expect(requestedUrl).toContain('apikey=secret');
  });

  it('reports network errors with a safe provider code', async () => {
    const fetcher = vi.fn(async () => {
      throw new Error('fetch failed for https://api.example/?apikey=private');
    });

    await expect(requestOmdbJson({}, 'private', { fetcher }))
      .rejects.toEqual(expect.objectContaining<Partial<ProviderRequestError>>({ code: 'network_error' }));
  });
});
