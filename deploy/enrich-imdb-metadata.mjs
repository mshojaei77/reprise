import { connect } from './database.mjs';
import { mapWithConcurrency } from '../src/lib/services/async.ts';
import { omdbPosterUrl, tmdbBackdropUrl, tmdbImageUrl, tmdbPosterUrl, tmdbProfileUrl } from '../src/lib/media/images.ts';
import { ProviderRequestError, requestOmdbJson, requestTmdbJson } from '../src/lib/services/provider-network.ts';
import {
  parseProviderDate,
  parseProviderRating,
  parseProviderRuntime,
  parseProviderScore,
  parseProviderVotes,
  parseReleaseYear,
} from '../src/lib/services/provider-normalize.ts';

const DEFAULT_LIMIT = 50;
const MAX_LIMIT = 500;
const concurrency = 4;

const usage = `IMDb provider enrichment
  node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --experimental-strip-types deploy/enrich-imdb-metadata.mjs --profile <username> --dry-run [--limit N]
  node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --experimental-strip-types deploy/enrich-imdb-metadata.mjs --profile <username> --apply [--limit N] [--retry-errors]
  Add --provider tmdb|omdb and --refresh to deliberately refresh a cached provider payload.`;

function parseArgs(args) {
  const options = { profile: '', mode: '', limit: DEFAULT_LIMIT, retryErrors: false, refresh: false, provider: 'both' };
  for (let index = 0; index < args.length; index += 1) {
    const value = args[index];
    if (value === '--profile') options.profile = args[++index] ?? '';
    else if (value === '--dry-run' || value === '--apply') options.mode = value.slice(2);
    else if (value === '--limit') options.limit = Number(args[++index]);
    else if (value === '--retry-errors') options.retryErrors = true;
    else if (value === '--refresh') options.refresh = true;
    else if (value === '--provider') options.provider = args[++index] ?? '';
    else throw new Error(`Unknown option: ${value}`);
  }
  if (!/^[a-z0-9][a-z0-9_-]{1,39}$/.test(options.profile)) {
    throw new Error('Provide an explicit valid --profile username.');
  }
  if (!['dry-run', 'apply'].includes(options.mode)) throw new Error('Choose exactly one of --dry-run or --apply.');
  if (!Number.isInteger(options.limit) || options.limit < 1 || options.limit > MAX_LIMIT) {
    throw new Error(`--limit must be an integer from 1 to ${MAX_LIMIT}.`);
  }
  if (!['both', 'tmdb', 'omdb'].includes(options.provider)) throw new Error('--provider must be tmdb or omdb.');
  if (options.refresh && options.mode !== 'apply') throw new Error('--refresh requires --apply.');
  return options;
}

async function targetProfile(client, username) {
  const { rows } = await client.query(
    `SELECT profile.id
     FROM local_accounts AS account
     JOIN profiles AS profile ON profile.id = account.profile_id
     WHERE account.username = $1`,
    [username],
  );
  if (rows.length !== 1) throw new Error('The requested local profile was not found.');
  return rows[0].id;
}

async function dueTitles(client, profileId, limit, hasOmdb, retryErrors, refresh, provider) {
  const { rows } = await client.query(
    `WITH imported_media AS (
       SELECT DISTINCT ON (media.id)
         media.id, media.kind, media.title, media.original_title, media.release_year,
         media.source_type, identifier.external_id AS imdb_id
       FROM personal_rating_imports AS imported
       JOIN media ON media.id = imported.media_id
       JOIN media_identifiers AS identifier
         ON identifier.media_id = media.id AND identifier.provider = 'imdb'
       WHERE imported.profile_id = $1
         AND imported.provider = 'imdb'
         AND imported.status IN ('imported', 'manual_rating_preserved')
       ORDER BY media.id, imported.external_id
     )
     SELECT item.*,
        (
          $6::text IN ('both','tmdb') AND ($5::boolean OR tmdb.media_id IS NULL
            OR tmdb.status = 'pending'
            OR (tmdb.status IN ('partial', 'error') AND (
              tmdb.retry_after IS NULL OR tmdb.retry_after <= now() OR ($4::boolean AND tmdb.status = 'error')
            ))
            OR (tmdb.status IN ('complete', 'not_found') AND tmdb.retry_after <= now()))
        ) AS tmdb_due,
        (
          $3::boolean AND $6::text IN ('both','omdb') AND ($5::boolean OR omdb.media_id IS NULL
            OR omdb.status = 'pending'
            OR (omdb.status IN ('partial', 'error') AND (
              omdb.retry_after IS NULL OR omdb.retry_after <= now() OR ($4::boolean AND omdb.status = 'error')
            ))
            OR (omdb.status IN ('complete', 'not_found') AND omdb.retry_after <= now()))
        ) AS omdb_due
     FROM imported_media AS item
     LEFT JOIN media_provider_metadata AS tmdb
       ON tmdb.media_id = item.id AND tmdb.provider = 'tmdb'
     LEFT JOIN media_provider_metadata AS omdb
       ON omdb.media_id = item.id AND omdb.provider = 'omdb'
      WHERE (
        ($6::text IN ('both','tmdb') AND ($5::boolean OR tmdb.media_id IS NULL
        OR tmdb.status = 'pending'
        OR (tmdb.status IN ('partial', 'error') AND (
          tmdb.retry_after IS NULL OR tmdb.retry_after <= now() OR ($4::boolean AND tmdb.status = 'error')
        ))
        OR (tmdb.status IN ('complete', 'not_found') AND tmdb.retry_after <= now())))
        OR ($3::boolean AND $6::text IN ('both','omdb') AND ($5::boolean OR omdb.media_id IS NULL
          OR omdb.status = 'pending'
          OR (omdb.status IN ('partial', 'error') AND (
            omdb.retry_after IS NULL OR omdb.retry_after <= now() OR ($4::boolean AND omdb.status = 'error')
          ))
          OR (omdb.status IN ('complete', 'not_found') AND omdb.retry_after <= now())))
      )
     ORDER BY item.id
     LIMIT $2`,
    [profileId, limit, hasOmdb, retryErrors, refresh, provider],
  );
  return rows;
}

function rateLimitedFetcher(intervalMs) {
  let chain = Promise.resolve();
  let nextAt = 0;
  return async (input, init) => {
    let release;
    const turn = new Promise(resolve => { release = resolve; });
    const previous = chain;
    chain = turn;
    await previous;
    const delay = Math.max(0, nextAt - Date.now());
    if (delay > 0) await new Promise(resolve => setTimeout(resolve, delay));
    nextAt = Date.now() + intervalMs;
    release();
    return fetch(input, init);
  };
}

const tmdbFetch = rateLimitedFetcher(250);
const omdbFetch = rateLimitedFetcher(200);

function selectFindResult(kind, result) {
  const candidates = kind === 'movie'
    ? result.movie_results ?? []
    : kind === 'series'
      ? result.tv_results ?? []
      : result.tv_episode_results ?? [];
  if (candidates.length === 0) return { candidate: null, ambiguous: false };
  if (candidates.length > 1) return { candidate: null, ambiguous: true };
  return { candidate: candidates[0], ambiguous: false };
}

function titleYear(details) {
  const year = parseReleaseYear(details.release_date ?? details.first_air_date ?? details.air_date);
  return year;
}

function providerRetryDelay(status, attemptCount) {
  if (status === 'complete') return 30 * 24 * 60 * 60 * 1000;
  if (status === 'not_found') return 90 * 24 * 60 * 60 * 1000;
  if (status === 'partial') return 7 * 24 * 60 * 60 * 1000;
  return Math.min(7 * 24 * 60 * 60 * 1000, 15 * 60 * 1000 * (2 ** Math.min(Math.max(0, attemptCount - 1), 9)));
}

function providerErrorCode(error) {
  return error instanceof ProviderRequestError ? error.code : 'provider_processing_error';
}

function normalizedTmdbPayload(details, sourceType, showDetails = null) {
  const source = details ?? {};
  const parent = showDetails ?? {};
  const credits = source.credits ?? {};
  const cast = credits.cast ?? source.guest_stars ?? [];
  const crew = credits.crew ?? source.crew ?? [];
  const directors = source.created_by?.map(person => person.name) ?? [];
  const writers = [];
  for (const person of crew) {
    if (['Director', 'Creator', 'Showrunner'].includes(person.job ?? '')) directors.push(person.name);
    if (['Writer', 'Screenplay', 'Story', 'Teleplay'].includes(person.job ?? '')) writers.push(person.name);
  }
  const releaseDate = parseProviderDate(source.release_date ?? source.first_air_date ?? source.air_date);
  const runtime = Number(source.runtime) || Number(source.episode_run_time?.[0]) || Number(source.runtime_minutes);
  const genres = source.genres ?? parent.genres ?? [];
  const keywordSource = source.keywords ?? parent.keywords ?? {};
  const keywords = Array.isArray(keywordSource)
    ? keywordSource
    : keywordSource.keywords ?? keywordSource.results ?? [];
  const posterPath = source.poster_path ?? parent.poster_path ?? null;
  const backdropPath = source.backdrop_path ?? parent.backdrop_path ?? null;

  return {
    tmdbId: source.id ?? null,
    tmdbMediaType: sourceType === 'TV Episode' ? 'tv_episode' : sourceType === 'TV Series' || sourceType === 'TV Mini Series' ? 'tv' : 'movie',
    tmdbParentId: source.show_id ?? source.id ?? null,
    title: source.title ?? source.name ?? source.original_name ?? null,
    originalTitle: source.original_title ?? source.original_name ?? null,
    overview: typeof source.overview === 'string' ? source.overview : null,
    releaseDate,
    releaseYear: titleYear(source) ?? titleYear(parent),
    runtimeMinutes: Number.isInteger(runtime) && runtime > 0 ? runtime : null,
    genres: [...new Set(genres.map(item => item.name).filter(name => typeof name === 'string' && name.trim()))],
    directors: [...new Set(directors.filter(name => typeof name === 'string' && name.trim()))],
    writers: [...new Set(writers.filter(name => typeof name === 'string' && name.trim()))],
    actors: [...new Set(cast.slice(0, 20).map(person => person.name).filter(name => typeof name === 'string' && name.trim()))],
    castCredits: cast.slice(0, 30).map(person => ({
      id: person.id, name: person.name, character: person.character ?? null,
      profileUrl: tmdbProfileUrl(person.profile_path),
      order: person.order ?? null,
    })),
    crewCredits: crew.slice(0, 60).map(person => ({
      id: person.id, name: person.name, job: person.job ?? null, department: person.department ?? null,
      profileUrl: tmdbProfileUrl(person.profile_path),
    })),
    themes: [...new Set(keywords.map(item => item.name).filter(name => typeof name === 'string' && name.trim()))].slice(0, 40),
    language: source.original_language ?? parent.original_language ?? null,
    productionCompanies: (source.production_companies ?? parent.production_companies ?? []).map(item => ({
      id: item.id, name: item.name, originCountry: item.origin_country ?? null, logoUrl: tmdbImageUrl(item.logo_path, 'w154'),
    })),
    productionCountries: (source.production_countries ?? parent.production_countries ?? [])
      .map(item => item.name).filter(Boolean),
    networks: (source.networks ?? parent.networks ?? []).map(item => item.name).filter(Boolean),
    creators: (source.created_by ?? parent.created_by ?? []).map(person => ({
      id: person.id, name: person.name, profileUrl: tmdbProfileUrl(person.profile_path),
    })),
    collection: source.belongs_to_collection ?? parent.belongs_to_collection ?? null,
    seasons: source.seasons ?? parent.seasons ?? [],
    seasonNumber: source.season_number ?? null,
    episodeNumber: source.episode_number ?? null,
    episodeCount: source.number_of_episodes ?? parent.number_of_episodes ?? null,
    seasonCount: source.number_of_seasons ?? parent.number_of_seasons ?? null,
    contentRatings: source.content_ratings?.results ?? source.release_dates?.results ?? [],
    externalIds: source.external_ids ?? parent.external_ids ?? {},
    popularity: Number.isFinite(source.popularity) ? source.popularity : null,
    communityRating: parseProviderRating(String(source.vote_average ?? '')),
    communityVotes: parseProviderVotes(String(source.vote_count ?? '')),
    posterUrl: tmdbPosterUrl(posterPath),
    backdropUrl: tmdbBackdropUrl(backdropPath),
  };
}

async function fetchTmdbMetadata(item) {
  if (!/^tt\d{7,10}$/.test(item.imdb_id)) {
    return { status: 'error', payload: {}, lastError: 'invalid_imdb_id' };
  }
  const found = await requestTmdbJson(
    `/find/${encodeURIComponent(item.imdb_id)}`,
    { external_source: 'imdb_id' },
    process.env.TMDB_API_KEY,
    { fetcher: tmdbFetch },
  );
  const selected = selectFindResult(item.kind, found);
  if (selected.ambiguous) {
    return { status: 'partial', payload: { matchCount: 'ambiguous' }, lastError: 'ambiguous_tmdb_match' };
  }
  if (!selected.candidate) return { status: 'not_found', payload: {}, lastError: null };

  let details;
  let showDetails = null;
  const candidate = selected.candidate;
  const append = item.kind === 'movie'
    ? 'credits,external_ids,keywords,release_dates'
    : item.kind === 'series'
      ? 'credits,external_ids,keywords,content_ratings'
      : 'credits,external_ids,keywords';
  if (item.kind === 'movie') {
    details = await requestTmdbJson(`/movie/${candidate.id}`, { append_to_response: append }, process.env.TMDB_API_KEY, { fetcher: tmdbFetch });
  } else if (item.kind === 'series') {
    details = await requestTmdbJson(`/tv/${candidate.id}`, { append_to_response: append }, process.env.TMDB_API_KEY, { fetcher: tmdbFetch });
  } else {
    const showId = candidate.show_id;
    const season = candidate.season_number;
    const episode = candidate.episode_number;
    if (![showId, season, episode].every(Number.isInteger)) {
      return { status: 'partial', payload: { tmdbId: candidate.id ?? null }, lastError: 'incomplete_episode_identity' };
    }
    details = await requestTmdbJson(
      `/tv/${showId}/season/${season}/episode/${episode}`,
      { append_to_response: append },
      process.env.TMDB_API_KEY,
      { fetcher: tmdbFetch },
    );
    showDetails = await requestTmdbJson(`/tv/${showId}`, {
      append_to_response: 'external_ids,keywords,content_ratings',
    }, process.env.TMDB_API_KEY, { fetcher: tmdbFetch });
  }
  const payload = normalizedTmdbPayload(details, item.source_type, showDetails);
  return {
    status: payload.title || payload.overview || payload.posterUrl ? 'complete' : 'partial',
    payload: { ...payload, match: candidate },
    lastError: payload.title || payload.overview || payload.posterUrl ? null : 'tmdb_details_incomplete',
  };
}

function normalizedOmdbPayload(response) {
  return {
    title: response.Title ?? null,
    year: response.Year ?? null,
    releaseYear: parseReleaseYear(response.Year),
    releaseDate: parseProviderDate(response.Released),
    runtimeMinutes: parseProviderRuntime(response.Runtime),
    genres: (response.Genre ?? '').split(',').map(value => value.trim()).filter(Boolean),
    directors: (response.Director ?? '').split(',').map(value => value.trim()).filter(Boolean),
    actors: (response.Actors ?? '').split(',').map(value => value.trim()).filter(Boolean),
    writers: (response.Writer ?? '').split(',').map(value => value.trim()).filter(Boolean),
    overview: response.Plot && response.Plot !== 'N/A' ? response.Plot : null,
    country: response.Country && response.Country !== 'N/A' ? response.Country : null,
    language: response.Language && response.Language !== 'N/A' ? response.Language : null,
    awards: response.Awards && response.Awards !== 'N/A' ? response.Awards : null,
    posterUrl: omdbPosterUrl(response.Poster),
    imdbRating: parseProviderRating(response.imdbRating),
    imdbVotes: parseProviderVotes(response.imdbVotes),
    metascore: parseProviderScore(response.Metascore),
    imdbId: response.imdbID ?? null,
    mediaType: response.Type ?? null,
  };
}

async function fetchOmdbMetadata(item) {
  const response = await requestOmdbJson(
    { i: item.imdb_id },
    process.env.OMDB_API_KEY,
    { fetcher: omdbFetch },
  );
  if (response.Response !== 'True') {
    const error = (response.Error ?? '').toLowerCase();
    if (error.includes('not found')) return { status: 'not_found', payload: {}, lastError: null };
    return { status: 'error', payload: {}, lastError: error.includes('limit') ? 'rate_limited' : 'omdb_error' };
  }
  const payload = normalizedOmdbPayload(response);
  return { status: 'complete', payload, lastError: null };
}

async function updateFromTmdb(client, mediaId, payload) {
  await client.query(
    `UPDATE media SET
       overview = COALESCE(overview, $1),
       release_date = COALESCE(release_date, $2::date),
       release_year = COALESCE(release_year, $3),
       runtime_minutes = COALESCE(runtime_minutes, $4),
       genres = CASE WHEN genres IS NULL OR cardinality(genres) = 0 THEN $5::text[] ELSE genres END,
        directors = CASE WHEN directors IS NULL OR cardinality(directors) = 0 THEN $6::text[] ELSE directors END,
        actors = CASE WHEN actors IS NULL OR cardinality(actors) = 0 THEN $7::text[] ELSE actors END,
        language = COALESCE(language, $8),
        themes = CASE WHEN themes IS NULL OR cardinality(themes) = 0 THEN $11::text[] ELSE themes END,
       community_rating = CASE
         WHEN community_rating_provider = 'tmdb' THEN COALESCE($9, community_rating)
         WHEN community_rating_provider IS NULL AND community_rating IS NULL AND community_votes IS NULL THEN $9
         ELSE community_rating END,
       community_votes = CASE
         WHEN community_rating_provider = 'tmdb' THEN COALESCE($10, community_votes)
         WHEN community_rating_provider IS NULL AND community_rating IS NULL AND community_votes IS NULL THEN $10
         ELSE community_votes END,
       community_rating_provider = CASE
         WHEN community_rating_provider = 'tmdb' THEN 'tmdb'
         WHEN community_rating_provider IS NULL AND community_rating IS NULL AND community_votes IS NULL THEN 'tmdb'
         ELSE community_rating_provider END
      WHERE id = $12`,
    [
      payload.overview,
      payload.releaseDate,
      payload.releaseYear,
      payload.runtimeMinutes,
      payload.genres.length ? payload.genres : null,
      payload.directors.length ? payload.directors : null,
      payload.actors.length ? payload.actors : null,
      payload.language,
      payload.communityRating,
      payload.communityVotes,
      payload.themes.length ? payload.themes : null,
      mediaId,
    ],
  );
}

async function updateFromOmdb(client, mediaId, payload) {
  await client.query(
    `UPDATE media SET
       overview = COALESCE(overview, $1),
       release_date = COALESCE(release_date, $2::date),
       release_year = COALESCE(release_year, $3),
       runtime_minutes = COALESCE(runtime_minutes, $4),
       genres = CASE WHEN genres IS NULL OR cardinality(genres) = 0 THEN $5::text[] ELSE genres END,
       directors = CASE WHEN directors IS NULL OR cardinality(directors) = 0 THEN $6::text[] ELSE directors END,
       actors = CASE WHEN actors IS NULL OR cardinality(actors) = 0 THEN $7::text[] ELSE actors END,
       language = COALESCE(language, $8)
     WHERE id = $9`,
    [
      payload.overview,
      payload.releaseDate,
      payload.releaseYear,
      payload.runtimeMinutes,
      payload.genres.length ? payload.genres : null,
      payload.directors.length ? payload.directors : null,
      payload.actors.length ? payload.actors : null,
      payload.language,
      mediaId,
    ],
  );
}

async function saveTmdbIdentifier(client, item, payload) {
  const externalId = payload.tmdbId;
  if (!Number.isInteger(externalId) || externalId <= 0) return false;
  const [byMedia] = (await client.query(
    `SELECT external_id FROM media_identifiers WHERE media_id = $1 AND provider = 'tmdb'`,
    [item.id],
  )).rows;
  if (byMedia && byMedia.external_id !== String(externalId)) return false;
  const [byProviderId] = (await client.query(
    `SELECT media_id FROM media_identifiers
     WHERE provider = 'tmdb' AND kind = $1 AND external_id = $2`,
    [item.kind, String(externalId)],
  )).rows;
  if (byProviderId && byProviderId.media_id !== item.id) return false;
  if (!byMedia && !byProviderId) {
    await client.query(
      `INSERT INTO media_identifiers (media_id, kind, provider, external_id)
       VALUES ($1,$2,'tmdb',$3)
       ON CONFLICT DO NOTHING`,
      [item.id, item.kind, String(externalId)],
    );
    const [saved] = (await client.query(
      `SELECT media_id FROM media_identifiers WHERE media_id = $1 AND provider = 'tmdb'`,
      [item.id],
    )).rows;
    if (!saved) return false;
    const [identity] = (await client.query(
      `SELECT media_id FROM media_identifiers
       WHERE provider = 'tmdb' AND kind = $1 AND external_id = $2`,
      [item.kind, String(externalId)],
    )).rows;
    if (!identity || identity.media_id !== item.id) return false;
  }
  return true;
}

async function saveProviderResult(client, item, provider, result, attemptCount) {
  const mediaId = item.id;
  const retryAfter = new Date(Date.now() + providerRetryDelay(result.status, attemptCount));
  const fetchedAt = result.status === 'error' ? null : new Date();
  await client.query('BEGIN');
  try {
    if (result.status === 'complete') {
      if (provider === 'tmdb') {
        const linked = await saveTmdbIdentifier(client, item, result.payload);
        if (!linked) {
          result = {
            status: 'partial',
            payload: { ...result.payload, identityConflict: true },
            lastError: 'tmdb_identity_conflict',
          };
        } else {
          await updateFromTmdb(client, mediaId, result.payload);
        }
      }
      else await updateFromOmdb(client, mediaId, result.payload);
    }
    await client.query(
      `INSERT INTO media_provider_metadata (
         media_id, provider, status, payload, attempt_count, last_attempt_at, retry_after, fetched_at, last_error
       ) VALUES ($1,$2,$3,$4::jsonb,1,now(),$5,$6,$7)
       ON CONFLICT (media_id, provider) DO UPDATE SET
         status = EXCLUDED.status,
         payload = EXCLUDED.payload,
         attempt_count = media_provider_metadata.attempt_count + 1,
         last_attempt_at = now(),
         retry_after = EXCLUDED.retry_after,
         fetched_at = COALESCE(EXCLUDED.fetched_at, media_provider_metadata.fetched_at),
         last_error = EXCLUDED.last_error`,
      [mediaId, provider, result.status, JSON.stringify(result.payload), retryAfter, fetchedAt, result.lastError],
    );
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw error;
  }
}

async function enrichProvider(client, item, provider) {
  const { rows: [previous] } = await client.query(
    `SELECT attempt_count FROM media_provider_metadata WHERE media_id = $1 AND provider = $2`,
    [item.id, provider],
  );
  const attemptCount = Number(previous?.attempt_count ?? 0) + 1;
  let result;
  try {
    result = provider === 'tmdb'
      ? await fetchTmdbMetadata(item)
      : await fetchOmdbMetadata(item);
  } catch (error) {
    result = { status: 'error', payload: {}, lastError: providerErrorCode(error) };
  }
  await saveProviderResult(client, item, provider, result, attemptCount);
  return result.status;
}

async function main() {
  const rawArgs = process.argv.slice(2);
  if (rawArgs.length === 1 && rawArgs[0] === '--help') {
    console.log(usage);
    return;
  }
  const options = parseArgs(rawArgs);
  if (options.mode === 'apply' && process.env.REPRISE_OFFLINE_MODE !== 'false') {
    throw new Error('Provider enrichment is disabled. Set REPRISE_OFFLINE_MODE=false for this explicit run.');
  }
  if (options.mode === 'apply' && options.provider !== 'omdb' && !process.env.TMDB_API_KEY) {
    throw new Error('TMDB_API_KEY is not configured in the server environment.');
  }
  if (options.mode === 'apply' && options.provider === 'omdb' && !process.env.OMDB_API_KEY) {
    throw new Error('OMDB_API_KEY is not configured in the server environment.');
  }

  const client = await connect();
  try {
    const profileId = await targetProfile(client, options.profile);
    const queue = await dueTitles(
      client,
      profileId,
      options.limit,
      Boolean(process.env.OMDB_API_KEY),
      options.retryErrors,
      options.refresh,
      options.provider,
    );
    if (options.mode === 'dry-run') {
      console.log(`Provider enrichment dry run for ${options.profile}`);
      console.log(`Queued unique titles: ${queue.length}`);
      console.log(`Batch limit: ${options.limit}`);
      console.log(`TMDB configured: ${Boolean(process.env.TMDB_API_KEY)}`);
      console.log(`OMDb configured: ${Boolean(process.env.OMDB_API_KEY)}`);
      console.log('No external requests or database changes were made.');
      return;
    }

    console.log(`Enriching ${queue.length} unique titles for ${options.profile}${options.refresh ? ' (refresh)' : ''}.`);
    const summary = await mapWithConcurrency(queue, concurrency, async item => {
      const worker = await connect();
      try {
        const result = { tmdb: null, omdb: null };
        if (item.tmdb_due) result.tmdb = await enrichProvider(worker, item, 'tmdb');
        if (item.omdb_due && process.env.OMDB_API_KEY) result.omdb = await enrichProvider(worker, item, 'omdb');
        return result;
      } finally {
        await worker.end();
      }
    });
    const counts = { complete: 0, not_found: 0, partial: 0, error: 0 };
    for (const providerResult of summary) {
      for (const status of Object.values(providerResult)) {
        if (status) counts[status] += 1;
      }
    }
    console.log(`Provider results — complete: ${counts.complete}, not found: ${counts.not_found}, partial: ${counts.partial}, failed: ${counts.error}.`);
    console.log('A later --apply run resumes titles whose provider-cache retry time is due.');
  } finally {
    await client.end();
  }
}

main().catch(error => {
  console.error(error instanceof Error ? error.message : 'Provider enrichment failed.');
  process.exitCode = 1;
});
