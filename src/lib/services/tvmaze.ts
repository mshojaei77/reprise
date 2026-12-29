import { safeFetch } from './safe-fetch.ts';

export type ProviderResult<T> =
  | { status: 'success'; value: T; fetchedAt: string }
  | { status: 'not_found' }
  | { status: 'rate_limited'; retryAfterMs: number }
  | { status: 'invalid_response' }
  | { status: 'temporary_failure'; code: string };

export type TvmazeEpisode = {
  id: number;
  name: string;
  season: number;
  number: number | null;
  airdate: string | null;
  airtime: string | null;
  runtime: number | null;
  summary: string | null;
  image: { medium?: string | null; original?: string | null } | null;
};

export type TvmazeShow = {
  id: number;
  name: string;
  status: string | null;
  premiered: string | null;
  ended: string | null;
  summary: string | null;
  genres: string[];
  schedule: { time: string; days: string[] };
  image: { medium?: string | null; original?: string | null } | null;
  network: { name: string; country?: { name?: string | null } | null } | null;
  webChannel: { name: string } | null;
};

export type TvmazeFetcher = typeof safeFetch;

function retryAfter(response: Response) {
  const value = response.headers.get('retry-after');
  const seconds = Number(value);
  const parsed = Number.isFinite(seconds) ? seconds * 1000 : value ? Date.parse(value) - Date.now() : 0;
  return Math.min(60_000, Math.max(1000, Number.isFinite(parsed) && parsed > 0 ? parsed : 5000));
}

export function tvmazeRedirectTarget(url: URL, location: string | null): URL | null {
  if (!location) return null;
  try {
    const target = new URL(location, url);
    return target.protocol === 'https:' && target.hostname === 'api.tvmaze.com' && !target.port
      && !target.username && !target.password ? target : null;
  } catch {
    return null;
  }
}

async function request<T>(url: URL, fetcher: TvmazeFetcher, allowLookupRedirect = false): Promise<ProviderResult<T>> {
  try {
    const init = { signal: AbortSignal.timeout(8000), headers: { Accept: 'application/json' } };
    let response = await fetcher(url, init, ['api.tvmaze.com']);
    if (allowLookupRedirect && response.status === 301) {
      const target = tvmazeRedirectTarget(url, response.headers.get('location'));
      if (!target) return { status: 'invalid_response' };
      response = await fetcher(target, init, ['api.tvmaze.com']);
    }
    if (response.status === 404) return { status: 'not_found' };
    if (response.status === 429) return { status: 'rate_limited', retryAfterMs: retryAfter(response) };
    if (!response.ok) return { status: 'temporary_failure', code: 'http_' + response.status };
    try { return { status: 'success', value: await response.json() as T, fetchedAt: new Date().toISOString() }; }
    catch { return { status: 'invalid_response' }; }
  } catch (error) {
    const code = error instanceof Error && 'cause' in error && error.cause instanceof Error && 'code' in error.cause
      ? String(error.cause.code) : error instanceof Error ? error.name : 'network_failure';
    return { status: 'temporary_failure', code: code.slice(0, 80) };
  }
}

export function lookupTvmazeShowByImdb(imdbId: string, fetcher: TvmazeFetcher = safeFetch): Promise<ProviderResult<TvmazeShow>> {
  if (!/^tt\d{7,10}$/.test(imdbId)) return Promise.resolve({ status: 'not_found' });
  const url = new URL('https://api.tvmaze.com/lookup/shows');
  url.searchParams.set('imdb', imdbId);
  return request<TvmazeShow>(url, fetcher, true);
}

export function getTvmazeEpisodes(tvmazeId: number, fetcher: TvmazeFetcher = safeFetch): Promise<ProviderResult<TvmazeEpisode[]>> {
  if (!Number.isSafeInteger(tvmazeId) || tvmazeId <= 0) return Promise.resolve({ status: 'not_found' });
  const url = new URL('https://api.tvmaze.com/shows/' + tvmazeId + '/episodes');
  url.searchParams.set('specials', '1');
  return request<TvmazeEpisode[]>(url, fetcher);
}
