import 'server-only';

import { eq } from 'drizzle-orm';
import { getDatabase } from '@/lib/db/connection';
import { mediaIdentifiers, mediaProviderMetadata } from '@/lib/db/schema';
import { providerHealthSnapshot } from './health';
import { requestTraktRelated } from './trakt-api';
import { safeFetch } from '@/lib/services/safe-fetch';
import { lookupTvmazeShowByImdb } from '@/lib/services/tvmaze';
import { artworkContentType } from '@/lib/media/artwork-source';

export type ProbeStatus = 'healthy' | 'unavailable' | 'rate_limited' | 'authentication_required'
  | 'permission_required' | 'not_found' | 'not_configured' | 'not_requested' | 'not_tested' | 'invalid_response';

export type ProviderProbe = {
  provider: string;
  metadata: ProbeStatus;
  artwork: ProbeStatus;
  checkedAt: string;
  detail?: string;
};

const timeout = () => AbortSignal.timeout(8000);

function responseStatus(status: number): ProbeStatus {
  if (status === 404) return 'not_found';
  if (status === 401) return 'authentication_required';
  if (status === 403) return 'permission_required';
  if (status === 429) return 'rate_limited';
  return status >= 200 && status < 300 ? 'healthy' : 'unavailable';
}

async function imageProbe(source: string | null | undefined, host: string): Promise<ProbeStatus> {
  if (!source) return 'not_found';
  try {
    const response = await safeFetch(source, {
      headers: { Accept: 'image/jpeg,image/png,image/webp' },
      signal: timeout(),
      maxBytes: 10 * 1024 * 1024,
    }, [host]);
    if (!response.ok) return responseStatus(response.status);
    const declared = response.headers.get('content-type')?.split(';', 1)[0].toLowerCase();
    const bytes = new Uint8Array(await response.arrayBuffer());
    return declared && artworkContentType(bytes) === declared ? 'healthy' : 'invalid_response';
  } catch {
    return 'unavailable';
  }
}

async function jsonProbe(url: URL, headers: HeadersInit, host: string): Promise<{ status: ProbeStatus; value?: unknown }> {
  try {
    const response = await safeFetch(url, { headers, signal: timeout(), maxBytes: 2 * 1024 * 1024 }, [host]);
    if (!response.ok) return { status: responseStatus(response.status) };
    try { return { status: 'healthy', value: await response.json() as unknown }; }
    catch { return { status: 'invalid_response' }; }
  } catch {
    return { status: 'unavailable' };
  }
}

export async function probeProviders(): Promise<ProviderProbe[]> {
  const checkedAt = new Date().toISOString();
  const apiHeaders = { Accept: 'application/json' };
  const tmdbKey = process.env.TMDB_API_KEY;
  const tmdb = tmdbKey ? new URL('https://api.themoviedb.org/3/movie/550') : null;
  tmdb?.searchParams.set('api_key', tmdbKey!);
  const tmdbResult = tmdb
    ? await jsonProbe(tmdb, apiHeaders, 'api.themoviedb.org') : { status: 'authentication_required' as const };
  const tmdbImageUrl = tmdbResult.status === 'healthy' && tmdbResult.value && typeof tmdbResult.value === 'object'
    && typeof (tmdbResult.value as Record<string, unknown>).poster_path === 'string'
    ? `https://image.tmdb.org/t/p/w500${(tmdbResult.value as Record<string, unknown>).poster_path}` : null;

  const fanartKey = process.env.FANART_TV_API_KEY;
  const fanartUrl = new URL('https://webservice.fanart.tv/v3.2/movies/550');
  const fanartResult = fanartKey ? await jsonProbe(fanartUrl, { ...apiHeaders, 'api-key': fanartKey }, 'webservice.fanart.tv')
    : { status: 'authentication_required' as const };
  const fanartImage = fanartResult.status === 'healthy' && fanartResult.value && typeof fanartResult.value === 'object'
    ? (((fanartResult.value as Record<string, unknown>).movieposter as Array<Record<string, unknown>> | undefined)?.[0]?.url as string | undefined) ?? null
    : null;

  const traktKey = process.env.TRAKT_CLIENT_ID;
  const trakt = traktKey ? await requestTraktRelated('movie', 550, traktKey, safeFetch) : { status: 'authentication_required' as const };
  const traktStatus: ProbeStatus = trakt.status === 'success' ? 'healthy'
    : trakt.status === 'authentication_failed' || trakt.status === 'authentication_required' ? 'authentication_required'
      : trakt.status === 'temporary_failure' ? 'unavailable' : trakt.status;

  const tvmaze = await lookupTvmazeShowByImdb('tt0903747');
  const tvmazeImage = tvmaze.status === 'success'
    ? tvmaze.value.image?.original ?? tvmaze.value.image?.medium ?? null : null;
  const tvmazeStatus: ProbeStatus = tvmaze.status === 'success' ? 'healthy'
    : tvmaze.status === 'temporary_failure' ? 'unavailable'
      : tvmaze.status === 'rate_limited' ? 'rate_limited' : tvmaze.status;

  const malKey = process.env.MAL_CLIENT_ID;
  const malUrl = new URL('https://api.myanimelist.net/v2/anime/1');
  malUrl.searchParams.set('fields', 'id,main_picture');
  const malResult = malKey
    ? await jsonProbe(malUrl, { ...apiHeaders, 'X-MAL-CLIENT-ID': malKey }, 'api.myanimelist.net')
    : { status: 'authentication_required' as const };
  const malImage = malResult.status === 'healthy' && malResult.value && typeof malResult.value === 'object'
    ? (((malResult.value as Record<string, unknown>).main_picture as Record<string, unknown> | undefined)?.medium as string | undefined) ?? null
    : null;

  const [omdbMeta, omdbArtwork, fanartArtwork, tvmazeArtwork, malArtwork, cache] = await Promise.all([
    (async (): Promise<ProbeStatus> => {
      if (!process.env.OMDB_API_KEY) return 'authentication_required';
      const current = await providerHealthSnapshot();
      if (current.omdbRequests >= current.dailyLimit) return 'rate_limited';
      const db = getDatabase();
      const [identifier] = db ? await db.select({ id: mediaIdentifiers.externalId }).from(mediaIdentifiers)
        .where(eq(mediaIdentifiers.provider, 'imdb')).limit(1) : [];
      if (!identifier?.id) return 'not_found';
      const url = new URL('https://www.omdbapi.com/');
      url.searchParams.set('apikey', process.env.OMDB_API_KEY);
      url.searchParams.set('i', identifier.id);
      const result = await jsonProbe(url, apiHeaders, 'www.omdbapi.com');
      return result.status;
    })(),
    (async (): Promise<ProbeStatus> => {
      const db = getDatabase();
      const [row] = db ? await db.select({ payload: mediaProviderMetadata.payload }).from(mediaProviderMetadata)
        .where(eq(mediaProviderMetadata.provider, 'omdb')).limit(1) : [];
      const payload = row?.payload as Record<string, unknown> | undefined;
      return imageProbe(typeof payload?.posterUrl === 'string' ? payload.posterUrl : null, 'm.media-amazon.com');
    })(),
    imageProbe(fanartImage, 'assets.fanart.tv'),
    imageProbe(tvmazeImage, 'static.tvmaze.com'),
    (async (): Promise<ProbeStatus> => {
      if (!malImage) return malResult.status;
      try {
        return new URL(malImage).hostname === 'cdn.myanimelist.net'
          ? imageProbe(malImage, 'cdn.myanimelist.net') : 'permission_required';
      } catch {
        return 'invalid_response';
      }
    })(),
    providerHealthSnapshot(),
  ]);
  const watchmodeMetadata: ProbeStatus = process.env.WATCHMODE_API_KEY
    ? (cache.providers.watchmode?.metadata?.status as ProbeStatus | undefined) ?? 'not_tested'
    : 'not_configured';

  return [
    { provider: 'tmdb', metadata: tmdbResult.status, artwork: await imageProbe(tmdbImageUrl, 'image.tmdb.org'), checkedAt },
    { provider: 'omdb', metadata: omdbMeta, artwork: omdbArtwork, checkedAt,
      ...(cache.omdbRequests >= cache.dailyLimit ? { detail: 'Daily enrichment limit reached.' } : {}) },
    { provider: 'fanart', metadata: fanartResult.status, artwork: fanartArtwork, checkedAt },
    { provider: 'trakt', metadata: traktStatus, artwork: 'not_requested', checkedAt },
    { provider: 'tvmaze', metadata: tvmazeStatus, artwork: tvmazeArtwork, checkedAt },
    { provider: 'mal', metadata: malResult.status, artwork: malArtwork, checkedAt },
    { provider: 'watchmode', metadata: watchmodeMetadata, artwork: 'not_requested', checkedAt,
      detail: 'Health is reported from the background worker to avoid spending streaming-availability credits on probes.' },
  ];
}
