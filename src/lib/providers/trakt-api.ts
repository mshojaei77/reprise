export type TraktMediaKind = 'movie' | 'series';

export type TraktRelatedTitle = {
  title: string;
  year: number | null;
  tmdbId: number;
  imdbId: string | null;
  traktId: number | null;
  slug: string | null;
};

export type TraktResult<T> =
  | { status: 'success'; value: T }
  | { status: 'not_found' }
  | { status: 'authentication_required' }
  | { status: 'authentication_failed' }
  | { status: 'rate_limited'; retryAfterMs: number }
  | { status: 'invalid_response' }
  | { status: 'temporary_failure'; code: string };

export type TraktFetcher = (
  input: RequestInfo | URL,
  init: RequestInit & { maxBytes?: number },
  allowedHosts: readonly string[],
) => Promise<Response>;

type TraktApiResult = TraktResult<unknown>;

function retryAfter(response: Response) {
  const value = response.headers.get('retry-after');
  const seconds = Number(value);
  const parsed = Number.isFinite(seconds) ? seconds * 1000 : value ? Date.parse(value) - Date.now() : 0;
  return Math.min(60 * 60 * 1000, Math.max(1000, Number.isFinite(parsed) && parsed > 0 ? parsed : 5000));
}

function identifier(value: unknown) {
  return Number.isSafeInteger(value) && Number(value) > 0 ? Number(value) : null;
}

function relatedTitles(value: unknown): TraktRelatedTitle[] | null {
  if (!Array.isArray(value)) return null;
  return value.flatMap(item => {
    if (!item || typeof item !== 'object') return [];
    const record = item as Record<string, unknown>;
    const ids = record.ids && typeof record.ids === 'object' ? record.ids as Record<string, unknown> : {};
    const title = typeof record.title === 'string' ? record.title.trim().slice(0, 240) : '';
    const tmdbId = identifier(ids.tmdb);
    if (!title || !tmdbId) return [];
    return [{
      title,
      year: Number.isInteger(record.year) && Number(record.year) >= 1870 && Number(record.year) <= 9999
        ? Number(record.year) : null,
      tmdbId,
      imdbId: typeof ids.imdb === 'string' && /^tt\d{7,10}$/.test(ids.imdb) ? ids.imdb : null,
      traktId: identifier(ids.trakt),
      slug: typeof ids.slug === 'string' ? ids.slug.slice(0, 180) : null,
    }];
  }).slice(0, 20);
}

export async function requestTraktRelated(
  kind: TraktMediaKind,
  tmdbId: string | number,
  clientId: string | undefined,
  fetcher: TraktFetcher,
): Promise<TraktResult<TraktRelatedTitle[]>> {
  if (!clientId?.trim()) return { status: 'authentication_required' };
  const id = typeof tmdbId === 'number' ? String(tmdbId) : tmdbId.trim();
  if (!/^\d{1,12}$/.test(id) || Number(id) <= 0) return { status: 'not_found' };
  const headers = {
    Accept: 'application/json',
    'Content-Type': 'application/json',
    'User-Agent': 'Watchify/0.1.0',
    'trakt-api-key': clientId,
    'trakt-api-version': '2',
  };
  const request = async (url: URL): Promise<TraktApiResult> => {
    try {
      const response = await fetcher(url, {
        method: 'GET', redirect: 'error', signal: AbortSignal.timeout(8000), maxBytes: 2 * 1024 * 1024, headers,
      }, ['api.trakt.tv']);
      if (response.status === 404) return { status: 'not_found' };
      if (response.status === 401 || response.status === 403) return { status: 'authentication_failed' };
      if (response.status === 429) return { status: 'rate_limited', retryAfterMs: retryAfter(response) };
      if (!response.ok) return { status: 'temporary_failure', code: 'http_' + response.status };
      try { return { status: 'success', value: await response.json() as unknown }; }
      catch { return { status: 'invalid_response' }; }
    } catch (error) {
      const code = error instanceof Error && 'cause' in error && error.cause instanceof Error && 'code' in error.cause
        ? String(error.cause.code) : error instanceof Error ? error.name : 'network_failure';
      return { status: 'temporary_failure', code: code.slice(0, 80) };
    }
  };
  try {
    const type = kind === 'movie' ? 'movie' : 'show';
    const lookupUrl = new URL(`https://api.trakt.tv/search/tmdb/${id}`);
    lookupUrl.searchParams.set('type', type);
    lookupUrl.searchParams.set('limit', '5');
    const lookup = await request(lookupUrl);
    if (lookup.status !== 'success') return lookup;
    if (!Array.isArray(lookup.value)) return { status: 'invalid_response' };
    const match = lookup.value.find(item => {
      if (!item || typeof item !== 'object') return false;
      const entry = item as Record<string, unknown>;
      const media = entry[type] && typeof entry[type] === 'object' ? entry[type] as Record<string, unknown> : null;
      const ids = media?.ids && typeof media.ids === 'object' ? media.ids as Record<string, unknown> : null;
      return entry.type === type && identifier(ids?.tmdb) === Number(id) && identifier(ids?.trakt) !== null;
    }) as Record<string, unknown> | undefined;
    if (!match) return { status: 'not_found' };
    const media = match[type] as Record<string, unknown>;
    const ids = media.ids as Record<string, unknown>;
    const traktId = identifier(ids.trakt);
    if (!traktId) return { status: 'not_found' };

    const relatedUrl = new URL(`https://api.trakt.tv/${kind === 'movie' ? 'movies' : 'shows'}/${traktId}/related`);
    relatedUrl.searchParams.set('limit', '20');
    const relatedResponse = await request(relatedUrl);
    if (relatedResponse.status !== 'success') return relatedResponse;
    const parsed = relatedTitles(relatedResponse.value);
    if (!parsed) return { status: 'invalid_response' };
    return parsed.length ? { status: 'success', value: parsed } : { status: 'not_found' };
  } catch (error) {
    const code = error instanceof Error && 'cause' in error && error.cause instanceof Error && 'code' in error.cause
      ? String(error.cause.code) : error instanceof Error ? error.name : 'network_failure';
    return { status: 'temporary_failure', code: code.slice(0, 80) };
  }
}
