import { describe, expect, it, vi } from 'vitest';
import { requestTraktRelated, type TraktFetcher } from './trakt-api';

describe('Trakt related title adapter', () => {
  it('uses the public related endpoint and sends the client ID only in a header', async () => {
    const requestUrls: string[] = [];
    let requestHeaders = new Headers();
    const fetcher: TraktFetcher = vi.fn(async (input, init) => {
      requestUrls.push(String(input));
      requestHeaders = new Headers(init.headers);
      if (requestUrls.length === 1) return Response.json([{
        type: 'movie', score: 100, movie: { title: 'Seed', year: 1999, ids: { tmdb: 13, trakt: 99 } },
      }]);
      return Response.json([
        { title: 'Related title', year: 2020, ids: { tmdb: 550, imdb: 'tt1234567', trakt: 7, slug: 'related-title' }, images: { poster: ['https://unrequested.invalid/poster.webp'] } },
        { title: 'No verified TMDB mapping', year: 2021, ids: { trakt: 8 } },
      ]);
    });

    const result = await requestTraktRelated('movie', 13, 'client-secret-value', fetcher);

    expect(result).toEqual({ status: 'success', value: [{
      title: 'Related title', year: 2020, tmdbId: 550, imdbId: 'tt1234567', traktId: 7, slug: 'related-title',
    }] });
    expect(requestUrls).toEqual([
      'https://api.trakt.tv/search/tmdb/13?type=movie&limit=5',
      'https://api.trakt.tv/movies/99/related?limit=20',
    ]);
    expect(requestUrls.join('')).not.toContain('client-secret-value');
    expect(requestHeaders.get('trakt-api-key')).toBe('client-secret-value');
    expect(requestHeaders.get('trakt-api-version')).toBe('2');
  });

  it('does not make a request without a client ID and rejects invalid identifiers', async () => {
    const fetcher = vi.fn() as unknown as TraktFetcher;
    await expect(requestTraktRelated('series', 9, undefined, fetcher)).resolves.toEqual({ status: 'authentication_required' });
    await expect(requestTraktRelated('movie', 'https://127.0.0.1', 'configured', fetcher)).resolves.toEqual({ status: 'not_found' });
    expect(fetcher).not.toHaveBeenCalled();
  });

  it('returns typed rate limiting and malformed response states', async () => {
    const rateLimited: TraktFetcher = vi.fn(async () => new Response('', { status: 429, headers: { 'Retry-After': '120' } }));
    await expect(requestTraktRelated('movie', 13, 'configured', rateLimited))
      .resolves.toEqual({ status: 'rate_limited', retryAfterMs: 120_000 });

    const malformed: TraktFetcher = vi.fn(async () => Response.json({ items: [] }));
    await expect(requestTraktRelated('movie', 13, 'configured', malformed))
      .resolves.toEqual({ status: 'invalid_response' });
  });
});
