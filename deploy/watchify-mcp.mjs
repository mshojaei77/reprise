import readline from 'node:readline';
import pg from 'pg';
import { databaseConnectionString } from './database.mjs';

const { Pool } = pg;
const PROTOCOL_VERSION = '2026-07-28';
const profileUsername = process.env.REPRISE_LOCAL_PROFILE_USERNAME;
const pool = new Pool({ connectionString: databaseConnectionString(), max: 2, idleTimeoutMillis: 10_000 });
let profilePromise;
let pendingToolCalls = 0;
let inputClosed = false;
let poolEndPromise;

function closeWhenIdle() {
  if (inputClosed && pendingToolCalls === 0 && !poolEndPromise) poolEndPromise = pool.end();
}

const tools = [
  {
    name: 'search_catalog',
    title: 'Search Watchify catalog',
    description: 'Search the local movie, TV, and anime catalog. Returns verified catalog metadata, not generated titles.',
    inputSchema: { type: 'object', properties: {
      query: { type: 'string', minLength: 1, maxLength: 200 },
      kind: { type: 'string', enum: ['all', 'movie', 'series', 'anime'] },
      limit: { type: 'integer', minimum: 1, maximum: 25 },
    }, required: ['query'], additionalProperties: false },
  },
  {
    name: 'get_cinema_dna',
    title: 'Inspect Cinema DNA evidence',
    description: 'Return rating counts, strongest rated genres, and explicit preference settings for the configured local profile.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'get_viewing_history',
    title: 'Read viewing history',
    description: 'Return recent confirmed viewing events. Older aggregate-only saved states are labeled separately from dated events.',
    inputSchema: { type: 'object', properties: {
      limit: { type: 'integer', minimum: 1, maximum: 100 },
    }, additionalProperties: false },
  },
  {
    name: 'explain_recommendation',
    title: 'Explain a recommendation',
    description: 'Read the saved production recommendation evidence for a catalog title.',
    inputSchema: { type: 'object', properties: {
      mediaId: { type: 'string', pattern: '^[0-9a-fA-F-]{36}$' },
    }, required: ['mediaId'], additionalProperties: false },
  },
  {
    name: 'generate_mix',
    title: 'Build a recommendation shortlist',
    description: 'Return a bounded shortlist from the saved production recommendation snapshot. It does not create or change a collection.',
    inputSchema: { type: 'object', properties: {
      topic: { type: 'string', maxLength: 80 },
      kind: { type: 'string', enum: ['all', 'movie', 'series', 'anime'] },
      limit: { type: 'integer', minimum: 1, maximum: 12 },
    }, additionalProperties: false },
  },
  {
    name: 'compare_creators',
    title: 'Compare creators',
    description: 'Compare saved ratings for two directors or actors using the local library only.',
    inputSchema: { type: 'object', properties: {
      first: { type: 'string', minLength: 1, maxLength: 120 },
      second: { type: 'string', minLength: 1, maxLength: 120 },
      role: { type: 'string', enum: ['director', 'actor'] },
    }, required: ['first', 'second', 'role'], additionalProperties: false },
  },
];

function send(message) {
  process.stdout.write(`${JSON.stringify(message)}\n`);
}

function rpcResult(id, result) {
  send({ jsonrpc: '2.0', id, result });
}

function rpcError(id, code, message) {
  send({ jsonrpc: '2.0', id, error: { code, message } });
}

function toolResult(value, isError = false) {
  return { content: [{ type: 'text', text: JSON.stringify(value) }], isError,
    _meta: { 'io.modelcontextprotocol/serverInfo': { name: 'watchify', version: '1.0.0' } } };
}

async function profileId() {
  if (!profileUsername) throw new Error('No local profile username is configured for this MCP process.');
  profilePromise ??= pool.query('SELECT profile_id FROM local_accounts WHERE username = $1 LIMIT 1', [profileUsername])
    .then(({ rows }) => {
      if (!rows[0]?.profile_id) throw new Error('The configured local profile is unavailable.');
      return rows[0].profile_id;
    });
  return profilePromise;
}

async function searchCatalog(args) {
  const query = typeof args.query === 'string' ? args.query.trim().slice(0, 200) : '';
  if (!query) throw new Error('Provide a title, creator, genre, or story query.');
  const kind = ['movie', 'series', 'anime'].includes(args.kind) ? args.kind : 'all';
  const limit = Number.isInteger(args.limit) ? Math.min(25, Math.max(1, args.limit)) : 12;
  const pattern = `%${query.replace(/[\\%_]/g, '\\$&')}%`;
  const { rows } = await pool.query(`
    SELECT m.id, m.title, m.kind, m.release_year AS year, m.genres, m.directors, m.actors,
      m.language, m.community_rating AS community_rating
    FROM media m
    WHERE m.kind IN ('movie', 'series')
      AND btrim(m.title) <> '' AND upper(btrim(m.title)) <> 'NULL'
      AND ($2 = 'all' OR ($2 = 'movie' AND m.kind = 'movie') OR ($2 = 'series' AND m.kind = 'series')
        OR ($2 = 'anime' AND (lower(coalesce(m.source_type, '')) LIKE '%anime%' OR
          (m.language = 'ja' AND 'Animation' = ANY(coalesce(m.genres, ARRAY[]::text[]))))))
      AND (m.title ILIKE $1 OR EXISTS (
        SELECT 1 FROM unnest(coalesce(m.genres, ARRAY[]::text[]) || coalesce(m.directors, ARRAY[]::text[]) ||
          coalesce(m.actors, ARRAY[]::text[]) || coalesce(m.themes, ARRAY[]::text[]) || coalesce(m.moods, ARRAY[]::text[])) AS term(value)
        WHERE term.value ILIKE $1
      ))
    ORDER BY lower(m.title), m.id
    LIMIT $3`, [pattern, kind, limit]);
  return { count: rows.length, titles: rows };
}

async function getCinemaDna() {
  const id = await profileId();
  const [summary, genres, preferences] = await Promise.all([
    pool.query(`SELECT count(*) FILTER (WHERE rating IS NOT NULL)::int AS rated_titles,
      count(*) FILTER (WHERE rating > 6.9)::int AS high_rated_titles,
      count(*) FILTER (WHERE favorite OR liked)::int AS explicit_likes,
      count(*) FILTER (WHERE watch_count > 0)::int AS viewed_titles
      FROM interaction_state WHERE profile_id = $1`, [id]),
    pool.query(`SELECT tag.name AS genre, count(*)::int AS high_rated_titles,
      round(avg(state.rating)::numeric, 2)::float AS average_rating
      FROM interaction_state state JOIN media title ON title.id = state.media_id
      CROSS JOIN LATERAL unnest(coalesce(title.genres, ARRAY[]::text[])) AS tag(name)
      WHERE state.profile_id = $1 AND state.rating > 6.9
      GROUP BY tag.name ORDER BY count(*) DESC, tag.name LIMIT 12`, [id]),
    pool.query(`SELECT dimension, value, state, horizon, expires_at
      FROM taste_preferences WHERE profile_id = $1 AND (expires_at IS NULL OR expires_at > now())
      ORDER BY dimension, value LIMIT 200`, [id]),
  ]);
  return { source: 'local interaction state and explicit preferences', summary: summary.rows[0],
    strongestRatedGenres: genres.rows, explicitPreferences: preferences.rows };
}

async function getViewingHistory(args) {
  const id = await profileId();
  const limit = Number.isInteger(args.limit) ? Math.min(100, Math.max(1, args.limit)) : 25;
  const { rows } = await pool.query(`
    SELECT event.id, event.kind, event.occurred_at, event.context->'rating' AS rating, title.title, title.id AS media_id
    FROM interaction_events event JOIN media title ON title.id = event.media_id
    WHERE event.profile_id = $1 AND event.kind IN ('watch_completed', 'rewatch_completed', 'watch_date_unknown')
      AND NOT EXISTS (SELECT 1 FROM interaction_events undo WHERE undo.reverts_event_id = event.id)
    ORDER BY event.occurred_at DESC, event.sequence DESC LIMIT $2`, [id, limit]);
  if (rows.length) return { source: 'dated interaction events', entries: rows };
  const legacy = await pool.query(`
    SELECT title.id AS media_id, title.title, state.watch_count, state.last_watched_at, state.rating
    FROM interaction_state state JOIN media title ON title.id = state.media_id
    WHERE state.profile_id = $1 AND state.watch_count > 0
    ORDER BY state.last_watched_at DESC NULLS LAST, title.title LIMIT $2`, [id, limit]);
  return { source: 'saved aggregate state; individual event rows are not available', entries: legacy.rows };
}

async function explainRecommendation(args) {
  const id = await profileId();
  const { rows } = await pool.query(`SELECT payload, model_revision, updated_at
    FROM recommendation_snapshots WHERE profile_id = $1 AND kind = 'discovery' LIMIT 1`, [id]);
  const match = rows[0]?.payload?.find?.(item => item.id === args.mediaId);
  if (!match) throw new Error('No current production recommendation evidence is available for that title.');
  return { modelRevision: rows[0].model_revision, updatedAt: rows[0].updated_at,
    title: match.title, score: match.score, reason: match.explanation, shortReason: match.short_reason,
    retrievalSources: match.retrieval_sources };
}

async function generateMix(args) {
  const id = await profileId();
  const topic = typeof args.topic === 'string' ? args.topic.trim().slice(0, 80) : '';
  const kind = ['movie', 'series', 'anime'].includes(args.kind) ? args.kind : 'all';
  const limit = Number.isInteger(args.limit) ? Math.min(12, Math.max(1, args.limit)) : 8;
  const pattern = topic ? `%${topic.replace(/[\\%_]/g, '\\$&')}%` : null;
  const { rows } = await pool.query(`
    SELECT title.id, title.title, title.kind, title.release_year AS year,
      recommendation->>'short_reason' AS short_reason, recommendation->>'explanation' AS explanation,
      recommendation->'retrieval_sources' AS retrieval_sources
    FROM recommendation_snapshots snapshot
    CROSS JOIN LATERAL jsonb_array_elements(snapshot.payload) AS recommendation
    JOIN media title ON title.id = (recommendation->>'id')::uuid
    WHERE snapshot.profile_id = $1 AND snapshot.kind = 'discovery'
      AND ($2 = 'all' OR ($2 = 'movie' AND title.kind = 'movie') OR ($2 = 'series' AND title.kind = 'series')
        OR ($2 = 'anime' AND (lower(coalesce(title.source_type, '')) LIKE '%anime%' OR
          (title.language = 'ja' AND 'Animation' = ANY(coalesce(title.genres, ARRAY[]::text[]))))))
      AND ($3::text IS NULL OR EXISTS (
        SELECT 1 FROM unnest(coalesce(title.genres, ARRAY[]::text[]) || coalesce(title.themes, ARRAY[]::text[]) ||
          coalesce(title.moods, ARRAY[]::text[])) AS term(value) WHERE term.value ILIKE $3
      ))
    ORDER BY (recommendation->>'rerank_score')::double precision DESC NULLS LAST, title.id
    LIMIT $4`, [id, kind, pattern, limit]);
  return { source: 'saved production recommendation snapshot', count: rows.length, titles: rows };
}

async function compareCreators(args) {
  const id = await profileId();
  const first = String(args.first ?? '').trim().slice(0, 120);
  const second = String(args.second ?? '').trim().slice(0, 120);
  const role = args.role === 'director' ? 'director' : args.role === 'actor' ? 'actor' : '';
  if (!first || !second || !role) throw new Error('Provide two creator names and choose director or actor.');
  const { rows } = await pool.query(`
    WITH creator_ratings AS (
      SELECT creator.name, state.rating
      FROM interaction_state state JOIN media title ON title.id = state.media_id
      CROSS JOIN LATERAL unnest(CASE WHEN $2 = 'director' THEN coalesce(title.directors, ARRAY[]::text[])
        ELSE coalesce(title.actors, ARRAY[]::text[]) END) AS creator(name)
      WHERE state.profile_id = $1 AND state.rating IS NOT NULL
        AND lower(creator.name) IN (lower($3), lower($4))
    )
    SELECT name, count(*)::int AS rated_titles, round(avg(rating)::numeric, 2)::float AS average_rating,
      count(*) FILTER (WHERE rating > 6.9)::int AS high_rated_titles
    FROM creator_ratings GROUP BY name ORDER BY lower(name)`, [id, role, first, second]);
  return { role, creators: rows };
}

async function callTool(name, args) {
  switch (name) {
    case 'search_catalog': return searchCatalog(args);
    case 'get_cinema_dna': return getCinemaDna();
    case 'get_viewing_history': return getViewingHistory(args);
    case 'explain_recommendation': return explainRecommendation(args);
    case 'generate_mix': return generateMix(args);
    case 'compare_creators': return compareCreators(args);
    default: throw new Error('Unknown Watchify tool.');
  }
}

function handle(message) {
  if (!message || message.jsonrpc !== '2.0' || typeof message.method !== 'string') return;
  const { id, method, params = {} } = message;
  if (method === 'notifications/initialized' || method === 'notifications/cancelled') return;
  if (method === 'ping') return rpcResult(id, {});
  if (method === 'server/discover') return rpcResult(id, {
    resultType: 'complete',
    protocolVersions: [PROTOCOL_VERSION],
    serverInfo: { name: 'watchify-local', title: 'Watchify local cinema tools', version: '0.1.0' },
    capabilities: { tools: { listChanged: false } },
    description: 'Read-only local Watchify search, taste evidence, history, and recommendation tools.',
  });
  if (method === 'initialize') return rpcResult(id, {
    protocolVersion: '2025-11-25', capabilities: { tools: {} },
    serverInfo: { name: 'watchify-local', version: '0.1.0' },
  });
  if (method === 'tools/list') return rpcResult(id, { resultType: 'complete', tools, ttlMs: 30_000, cacheScope: 'private' });
  if (method === 'tools/call') {
    const name = params?.name;
    const args = params?.arguments ?? {};
    pendingToolCalls += 1;
    void callTool(name, args).then(result => rpcResult(id, toolResult(result)))
      .catch(() => rpcResult(id, toolResult({ error: 'Watchify could not complete this read-only request.' }, true)))
      .finally(() => { pendingToolCalls -= 1; closeWhenIdle(); });
    return;
  }
  if (id !== undefined) rpcError(id, -32601, 'Method not found.');
}

const input = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
input.on('line', line => {
  if (!line.trim()) return;
  try { handle(JSON.parse(line)); }
  catch { rpcError(null, -32700, 'Invalid JSON-RPC message.'); }
});
input.on('close', () => { inputClosed = true; closeWhenIdle(); });
