import { describe, expect, it, vi } from 'vitest';
import { lookupTvmazeShowByImdb, tvmazeRedirectTarget, type TvmazeFetcher, type TvmazeShow } from './tvmaze';

const show: TvmazeShow = {
  id: 123, name: 'Example Show', status: 'Running', premiered: '2020-01-01', ended: null,
  summary: null, genres: ['Drama'], schedule: { time: '', days: [] }, image: null, network: null, webChannel: null,
};

describe('TVmaze IMDb lookup redirects', () => {
  it('follows one documented redirect only when it stays on the allowlisted host', async () => {
    const urls: string[] = [];
    const fetcher: TvmazeFetcher = vi.fn(async input => {
      urls.push(String(input));
      return urls.length === 1
        ? new Response(null, { status: 301, headers: { location: 'https://api.tvmaze.com/shows/123' } })
        : Response.json(show);
    }) as unknown as TvmazeFetcher;

    const result = await lookupTvmazeShowByImdb('tt0903747', fetcher);

    expect(result).toMatchObject({ status: 'success', value: { id: 123, name: 'Example Show' } });
    expect(urls).toEqual([
      'https://api.tvmaze.com/lookup/shows?imdb=tt0903747',
      'https://api.tvmaze.com/shows/123',
    ]);
  });

  it('rejects external redirect targets without making a second request', async () => {
    const fetcher = vi.fn(async () => new Response(null, {
      status: 301, headers: { location: 'https://127.0.0.1/private' },
    })) as unknown as TvmazeFetcher;

    await expect(lookupTvmazeShowByImdb('tt0903747', fetcher)).resolves.toEqual({ status: 'invalid_response' });
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(tvmazeRedirectTarget(new URL('https://api.tvmaze.com/lookup/shows'), '/shows/123')?.hostname)
      .toBe('api.tvmaze.com');
  });
});
