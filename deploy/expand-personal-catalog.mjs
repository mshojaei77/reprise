import { connect } from './database.mjs';
import { mapWithConcurrency } from '../src/lib/services/async.ts';
import {
  ProviderRequestError,
  requestTmdbJson,
} from '../src/lib/services/provider-network.ts';
import {
  parseProviderDate,
  parseProviderRating,
  parseProviderVotes,
  parseReleaseYear,
} from '../src/lib/services/provider-normalize.ts';
import { tmdbBackdropUrl, tmdbImageUrl, tmdbPosterUrl, tmdbProfileUrl } from '../src/lib/media/images.ts';

const DEFAULT_LIMIT = 800;
const MAX_LIMIT = 1000;
const DEFAULT_PAGES = 4;
const concurrency = 4;

const usage = `Expand the local catalog from this profile's TMDB taste evidence
  node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --experimental-strip-types deploy/expand-personal-catalog.mjs --profile <username> --apply [--limit 800] [--pages 4]`;

function parseArgs(args) {
  const options = { profile: '', apply: false, limit: DEFAULT_LIMIT, pages: DEFAULT_PAGES };
  for (let index = 0; index < args.length; index += 1) {
    const value = args[index];
    if (value === '--profile') options.profile = args[++index] ?? '';
    else if (value === '--apply') options.apply = true;
    else if (value === '--limit') options.limit = Number(args[++index]);
    else if (value === '--pages') options.pages = Number(args[++index]);
    else throw new Error(`Unknown option: ${value}`);
  }
  if (!/^[a-z0-9][a-z0-9_-]{1,39}$/.test(options.profile)) {
    throw new Error('Provide an explicit valid --profile username.');
  }
  if (!options.apply) throw new Error('Choose --apply to persist the bounded catalog expansion.');
  if (!Number.isInteger(options.limit) || options.limit < 100 || options.limit > MAX_LIMIT) {
    throw new Error(`--limit must be an integer from 100 to ${MAX_LIMIT}.`);
  }
  if (!Number.isInteger(options.pages) || options.pages < 1 || options.pages > 8) {
    throw new Error('--pages must be an integer from 1 to 8.');
  }
  return options;
}

function rateLimitedFetcher(intervalMs) {
  let queue = Promise.resolve();
  let nextAt = 0;
  return async (input, init) => {
    let release;
    const turn = new Promise(resolve => { release = resolve; });
    const previous = queue;
    queue = turn;
    await previous;
    const delay = Math.max(0, nextAt - Date.now());
    if (delay) await new Promise(resolve => setTimeout(resolve, delay));
    nextAt = Date.now() + intervalMs;
    release();
    return fetch(input, init);
  };
}

const providerFetch = rateLimitedFetcher(250);

async function targetProfile(client, username) {
  const { rows } = await client.query(
    `SELECT profile.id
     FROM profiles profile JOIN local_accounts account ON account.profile_id = profile.id
     WHERE account.username = $1`,
    [username],
  );
  if (rows.length !== 1) throw new Error('The requested local profile was not found.');
  return rows[0].id;
}

async function tasteSeed(client, profileId) {
  const { rows: ratings } = await client.query(
    `SELECT media.genres, state.rating
     FROM interaction_state state JOIN media ON media.id = state.media_id
     WHERE state.profile_id = $1 AND state.rating IS NOT NULL AND media.kind IN ('movie','series')`,
    [profileId],
  );
  const allRatings = ratings.map(item => Number(item.rating));
  const baseline = allRatings.reduce((sum, rating) => sum + rating, 0) / Math.max(1, allRatings.length);
  const groups = new Map();
  for (const row of ratings) {
    for (const genre of new Set(row.genres ?? [])) {
      const values = groups.get(genre) ?? [];
      values.push(Number(row.rating));
      groups.set(genre, values);
    }
  }
  const preferred = [...groups].map(([name, values]) => ({
    name,
    count: values.length,
    affinity: (values.reduce((sum, value) => sum + value, 0) + baseline * 3) / (values.length + 3) - baseline,
  })).filter(item => item.count >= 3).sort((a, b) => b.affinity - a.affinity || b.count - a.count)
    .slice(0, 8).map(item => item.name);

  const { rows: seeds } = await client.query(
    `SELECT media.kind, identifier.external_id AS tmdb_id
     FROM interaction_state state
     JOIN media ON media.id = state.media_id
     JOIN media_identifiers identifier ON identifier.media_id = media.id AND identifier.provider = 'tmdb'
     WHERE state.profile_id = $1 AND state.rating >= 8 AND NOT state.hidden AND NOT state.not_interested
       AND media.kind IN ('movie','series')
     ORDER BY state.rating DESC, state.rated_at DESC NULLS LAST, media.id
     LIMIT 20`,
    [profileId],
  );
  return { preferred, seeds, ratingCount: ratings.length };
}

async function tmdb(path, params = {}) {
  return requestTmdbJson(path, params, process.env.TMDB_API_KEY, { fetcher: providerFetch, timeoutMs: 15_000 });
}

function genreKey(value) {
  const normalized = value.trim().toLowerCase();
  if (normalized === 'sci-fi' || normalized === 'science-fiction') return 'science fiction';
  if (normalized === 'film noir') return 'film-noir';
  return normalized;
}

async function gatherCandidates(seed) {
  const [movieGenres, tvGenres] = await Promise.all([
    tmdb('/genre/movie/list', { language: 'en-US' }),
    tmdb('/genre/tv/list', { language: 'en-US' }),
  ]);
  const movieIds = new Map((movieGenres.genres ?? []).map(item => [genreKey(item.name), item.id]));
  const tvIds = new Map((tvGenres.genres ?? []).map(item => [genreKey(item.name), item.id]));
  const candidates = new Map();
  const add = (kind, result, source) => {
    if (!Number.isInteger(result?.id) || result.id <= 0) return;
    const key = `${kind}:${result.id}`;
    if (!candidates.has(key)) candidates.set(key, { kind, id: result.id, source });
  };

  for (const seedTitle of seed.seeds) {
    const type = seedTitle.kind === 'series' ? 'tv' : 'movie';
    const tmdbId = encodeURIComponent(seedTitle.tmdb_id);
    for (const relation of ['recommendations', 'similar']) {
      const result = await tmdb(`/${type}/${tmdbId}/${relation}`, { language: 'en-US', page: 1 });
      for (const item of result.results ?? []) add(type === 'tv' ? 'series' : 'movie', item, `rated-title-${relation}`);
    }
  }

  for (const [type, genres] of [['movie', movieIds], ['tv', tvIds]]) {
    const genreIds = seed.preferred.map(name => genres.get(genreKey(name))).filter(Number.isInteger);
    for (const genreId of genreIds) {
      for (let page = 1; page <= seed.pages; page += 1) {
        const result = await tmdb(`/discover/${type}`, {
          include_adult: false,
          language: 'en-US',
          sort_by: 'vote_average.desc',
          'vote_count.gte': 25,
          with_genres: genreId,
          page,
        });
        for (const item of result.results ?? []) add(type === 'tv' ? 'series' : 'movie', item, `preferred-genre-${genreId}`);
      }
    }
  }
  return [...candidates.values()];
}

function titleYear(details) {
  return parseReleaseYear(details.release_date ?? details.first_air_date);
}

function detailPayload(details, kind, credits, keywords, externalIds, ratings) {
  const cast = credits.cast ?? [];
  const crew = credits.crew ?? [];
  const directors = [
    ...(details.created_by ?? []).map(person => person.name),
    ...crew.filter(person => ['Director', 'Creator', 'Showrunner'].includes(person.job)).map(person => person.name),
  ];
  const writers = crew.filter(person => ['Writer', 'Screenplay', 'Story', 'Teleplay'].includes(person.job))
    .map(person => person.name);
  const releaseDate = parseProviderDate(details.release_date ?? details.first_air_date);
  const runtime = kind === 'movie' ? details.runtime : details.episode_run_time?.[0];
  const keywordItems = Array.isArray(keywords) ? keywords : keywords.results ?? [];
  const themes = [...new Set(keywordItems.map(item => item.name).filter(Boolean))].slice(0, 40);
  const networks = (details.networks ?? []).map(item => item.name).filter(Boolean);
  const productionCompanies = (details.production_companies ?? []).map(item => ({
    id: item.id, name: item.name, originCountry: item.origin_country ?? null, logoUrl: tmdbImageUrl(item.logo_path, 'w154'),
  }));
  const productionCountries = (details.production_countries ?? []).map(item => item.name).filter(Boolean);
  const genres = (details.genres ?? []).map(item => item.name).filter(Boolean);
  const posterPath = details.poster_path ?? null;
  const backdropPath = details.backdrop_path ?? null;
  return {
    tmdbId: details.id,
    tmdbMediaType: kind === 'series' ? 'tv' : 'movie',
    title: details.title ?? details.name ?? details.original_name ?? '',
    originalTitle: details.original_title ?? details.original_name ?? null,
    overview: details.overview || null,
    releaseDate,
    releaseYear: titleYear(details),
    runtimeMinutes: Number.isInteger(runtime) && runtime > 0 ? runtime : null,
    language: details.original_language ?? null,
    genres,
    directors: [...new Set(directors.filter(Boolean))],
    writers: [...new Set(writers.filter(Boolean))],
    actors: [...new Set(cast.slice(0, 30).map(person => person.name).filter(Boolean))],
    themes,
    productionCompanies,
    productionCountries,
    networks,
    creators: (details.created_by ?? []).map(person => ({
      id: person.id, name: person.name, profileUrl: tmdbProfileUrl(person.profile_path),
    })),
    collection: details.belongs_to_collection ?? null,
    seasons: details.seasons ?? [],
    seasonNumber: details.season_number ?? null,
    episodeCount: details.number_of_episodes ?? null,
    seasonCount: details.number_of_seasons ?? null,
    contentRatings: ratings.results ?? [],
    externalIds: externalIds ?? {},
    popularity: Number.isFinite(details.popularity) ? details.popularity : null,
    communityRating: parseProviderRating(String(details.vote_average ?? '')),
    communityVotes: parseProviderVotes(String(details.vote_count ?? '')),
    posterUrl: tmdbPosterUrl(posterPath),
    backdropUrl: tmdbBackdropUrl(backdropPath),
  };
}

async function fetchDetails(item) {
  const type = item.kind === 'series' ? 'tv' : 'movie';
  const append = item.kind === 'series'
    ? 'credits,keywords,external_ids,content_ratings'
    : 'credits,keywords,external_ids,release_dates';
  const result = await tmdb(`/${type}/${item.id}`, { append_to_response: append, language: 'en-US' });
  return detailPayload(
    result,
    item.kind,
    result.credits ?? {},
    result.keywords ?? {},
    result.external_ids ?? {},
    item.kind === 'series' ? result.content_ratings ?? {} : result.release_dates ?? {},
  );
}

async function saveCandidate(client, item, payload) {
  if (!payload.title || !Number.isInteger(payload.tmdbId)) return 'incomplete';
  const imdbId = payload.externalIds.imdb_id;
  await client.query('BEGIN');
  try {
    const { rows: existingTmdb } = await client.query(
      `SELECT media_id FROM media_identifiers WHERE provider = 'tmdb' AND kind = $1 AND external_id = $2`,
      [item.kind, String(payload.tmdbId)],
    );
    if (existingTmdb.length) {
      await client.query('ROLLBACK');
      return 'existing';
    }

    let mediaId = null;
    if (typeof imdbId === 'string' && /^tt\d{7,10}$/.test(imdbId)) {
      const { rows: imdbMatches } = await client.query(
        `SELECT media_id, kind FROM media_identifiers WHERE provider = 'imdb' AND external_id = $1 LIMIT 2`,
        [imdbId],
      );
      if (imdbMatches.length > 1 || (imdbMatches[0] && imdbMatches[0].kind !== item.kind)) {
        await client.query('ROLLBACK');
        return 'identity_conflict';
      }
      if (imdbMatches[0]) mediaId = imdbMatches[0].media_id;
    }

    if (!mediaId) {
      const { rows: [created] } = await client.query(
        `INSERT INTO media (
          kind, title, overview, release_date, runtime_minutes, release_year, original_title,
          source_type, language, genres, directors, actors, themes, community_rating,
          community_votes, community_rating_provider
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,'tmdb')
        RETURNING id`,
        [
          item.kind, payload.title, payload.overview, payload.releaseDate, payload.runtimeMinutes,
          payload.releaseYear, payload.originalTitle, item.kind === 'series' ? 'TV Series' : 'Movie',
          payload.language, payload.genres, payload.directors, payload.actors, payload.themes,
          payload.communityRating, payload.communityVotes,
        ],
      );
      mediaId = created.id;
    } else {
      await client.query(
        `UPDATE media SET
          overview = COALESCE(overview, $1), release_date = COALESCE(release_date, $2::date),
          runtime_minutes = COALESCE(runtime_minutes, $3), release_year = COALESCE(release_year, $4),
          original_title = COALESCE(original_title, $5), language = COALESCE(language, $6),
          genres = CASE WHEN genres IS NULL OR cardinality(genres) = 0 THEN $7::text[] ELSE genres END,
          directors = CASE WHEN directors IS NULL OR cardinality(directors) = 0 THEN $8::text[] ELSE directors END,
          actors = CASE WHEN actors IS NULL OR cardinality(actors) = 0 THEN $9::text[] ELSE actors END,
          themes = CASE WHEN themes IS NULL OR cardinality(themes) = 0 THEN $10::text[] ELSE themes END
        WHERE id = $11`,
        [
          payload.overview, payload.releaseDate, payload.runtimeMinutes, payload.releaseYear,
          payload.originalTitle, payload.language, payload.genres, payload.directors,
          payload.actors, payload.themes, mediaId,
        ],
      );
    }
    await client.query(
      `INSERT INTO media_identifiers (media_id, kind, provider, external_id)
       VALUES ($1,$2,'tmdb',$3) ON CONFLICT DO NOTHING`,
      [mediaId, item.kind, String(payload.tmdbId)],
    );
    if (typeof imdbId === 'string' && /^tt\d{7,10}$/.test(imdbId)) {
      await client.query(
        `INSERT INTO media_identifiers (media_id, kind, provider, external_id)
         VALUES ($1,$2,'imdb',$3) ON CONFLICT DO NOTHING`,
        [mediaId, item.kind, imdbId],
      );
    }
    await client.query(
      `INSERT INTO media_provider_metadata (
        media_id, provider, status, payload, attempt_count, last_attempt_at, retry_after, fetched_at, last_error
      ) VALUES ($1,'tmdb','complete',$2::jsonb,1,now(),now()+interval '30 days',now(),NULL)
      ON CONFLICT (media_id, provider) DO NOTHING`,
      [mediaId, JSON.stringify(payload)],
    );
    await client.query('COMMIT');
    return 'inserted';
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw error;
  }
}

async function main() {
  if (process.argv.length === 3 && process.argv[2] === '--help') {
    console.log(usage);
    return;
  }
  const options = parseArgs(process.argv.slice(2));
  if (process.env.REPRISE_OFFLINE_MODE !== 'false') throw new Error('Set REPRISE_OFFLINE_MODE=false for this explicit run.');
  if (!process.env.TMDB_API_KEY) throw new Error('TMDB_API_KEY is not configured in the migration service.');

  const client = await connect();
  try {
    const profileId = await targetProfile(client, options.profile);
    const taste = await tasteSeed(client, profileId);
    taste.pages = options.pages;
    if (!taste.ratingCount || !taste.preferred.length) throw new Error('No repeated rated-genre evidence is available.');
    console.log(`Building candidates from ${taste.ratingCount} personal ratings across ${taste.preferred.length} preference genres.`);
    const gathered = await gatherCandidates(taste);
    const { rows: existingRows } = await client.query(
      `SELECT kind, external_id FROM media_identifiers WHERE provider='tmdb'`,
    );
    const existing = new Set(existingRows.map(row => `${row.kind}:${row.external_id}`));
    const queue = gathered.filter(item => !existing.has(`${item.kind}:${item.id}`)).slice(0, options.limit);
    console.log(`Discovered ${gathered.length} unique TMDB candidates; ${queue.length} new details will be fetched (limit ${options.limit}).`);
    const outcomes = await mapWithConcurrency(queue, concurrency, async item => {
      const worker = await connect();
      try {
        const payload = await fetchDetails(item);
        const status = await saveCandidate(worker, item, payload);
        return { status, error: null };
      } catch (error) {
        return {
          status: 'failed',
          error: error instanceof ProviderRequestError ? error.code : 'provider_processing_error',
        };
      } finally {
        await worker.end();
      }
    });
    const counts = { inserted: 0, existing: 0, identity_conflict: 0, incomplete: 0, failed: 0 };
    const errors = new Map();
    for (const outcome of outcomes) {
      counts[outcome.status] += 1;
      if (outcome.error) errors.set(outcome.error, (errors.get(outcome.error) ?? 0) + 1);
    }
    console.log(`Candidate results — added: ${counts.inserted}, already present: ${counts.existing}, identity conflicts: ${counts.identity_conflict}, incomplete: ${counts.incomplete}, failed: ${counts.failed}.`);
    for (const [error, count] of errors) console.log(`${error}: ${count}`);
  } finally {
    await client.end();
  }
}

main().catch(error => {
  console.error(error instanceof Error ? error.message : 'Catalog expansion failed.');
  process.exitCode = 1;
});
