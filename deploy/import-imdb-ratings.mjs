import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { validateImdbCsv } from '../src/lib/imdb/csv.ts';
import { connect } from './database.mjs';

const usage = `IMDb rating import
  node --experimental-strip-types deploy/import-imdb-ratings.mjs validate <csv-path|->
  node --experimental-strip-types deploy/import-imdb-ratings.mjs import --profile <username> --dry-run <csv-path|->
  node --experimental-strip-types deploy/import-imdb-ratings.mjs import --profile <username> --apply <csv-path|->
  node --experimental-strip-types deploy/import-imdb-ratings.mjs status --profile <username>
  node --experimental-strip-types deploy/import-imdb-ratings.mjs unresolved --profile <username>`;

function options(args) {
  const result = { profile: '', mode: '', file: '' };
  for (let index = 0; index < args.length; index += 1) {
    const value = args[index];
    if (value === '--profile') result.profile = args[++index] ?? '';
    else if (value === '--dry-run' || value === '--apply') result.mode = value.slice(2);
    else if (!result.file) result.file = value;
    else throw new Error('Unexpected extra argument.');
  }
  return result;
}

async function readInput(file) {
  if (file !== '-') return readFile(file, 'utf8');
  process.stdin.setEncoding('utf8');
  let input = '';
  for await (const chunk of process.stdin) input += chunk;
  return input;
}

function printCsvSummary(summary) {
  console.log('IMDb CSV validation');
  console.log('-------------------');
  console.log(`Total records:       ${summary.total}`);
  console.log(`Validated:           ${summary.validated}`);
  console.log(`Unique IMDb IDs:     ${summary.uniqueImdbIds}`);
  console.log(`Average rating:      ${summary.averageRating}/10`);
  console.log(`Median rating:       ${summary.medianRating}/10`);
  console.log(`Ratings 8–10:        ${summary.rated8To10}`);
  console.log(`Ratings 9–10:        ${summary.rated9To10}`);
  console.log(`Ratings 1–4:         ${summary.rated1To4}`);
  console.log(`Rating dates:        ${summary.earliestRatingDate} to ${summary.latestRatingDate}`);
  console.log(`Partial release dates: ${summary.partialReleaseDates}`);
  console.log(`Missing runtimes:    ${summary.missingRuntime}`);
  console.log(`Missing directors:   ${summary.missingDirectors}`);
  for (const [type, count] of Object.entries(summary.typeCounts).sort(([a], [b]) => a.localeCompare(b))) {
    console.log(`  ${type}: ${count}`);
  }
}

function sourceHash(row) {
  return createHash('sha256').update(JSON.stringify(row.sourceRow)).digest('hex');
}

function idempotencyUuid(profileId, imdbId) {
  const bytes = createHash('sha256').update(`reprise:imdb-import:${profileId}:${imdbId}`).digest().subarray(0, 16);
  bytes[6] = (bytes[6] & 0x0f) | 0x50;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = bytes.toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

async function targetProfile(client, username) {
  if (!/^[a-z0-9][a-z0-9_-]{1,39}$/.test(username)) throw new Error('Provide an explicit valid --profile username.');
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

async function findMedia(client, row) {
  const { rows: identified } = await client.query(
    `SELECT media.id, media.kind
     FROM media_identifiers AS identifier
     JOIN media ON media.id = identifier.media_id
     WHERE identifier.provider = 'imdb' AND identifier.external_id = $1
     LIMIT 2`,
    [row.imdbId],
  );
  if (identified.length > 1 || (identified[0] && identified[0].kind !== row.mediaKind)) {
    return { id: identified[0]?.id ?? null, conflict: true, reason: 'identity_conflict' };
  }
  if (identified[0]) return { id: identified[0].id, existing: true, conflict: false };

  // Title-only matches are too weak to choose an identity safely.
  if (row.year === null) return { id: null, existing: false, conflict: false };
  const { rows: candidates } = await client.query(
    `SELECT media.id, media.kind, media.release_year, media.source_type,
       identifier.external_id AS other_imdb_id
     FROM media
     LEFT JOIN media_identifiers AS identifier
       ON identifier.media_id = media.id AND identifier.provider = 'imdb'
     WHERE media.kind = $1
       AND (lower(media.title) = lower($2)
         OR ($3::text IS NOT NULL AND lower(media.original_title) = lower($3)))
        AND media.release_year = $4
     ORDER BY media.id
     LIMIT 3`,
    [row.mediaKind, row.title, row.originalTitle, row.year],
  );
  if (candidates.length > 1) return { id: null, conflict: true, reason: 'identity_conflict' };
  const candidate = candidates[0];
  if (candidate?.other_imdb_id || (candidate?.source_type && candidate.source_type !== row.sourceType)) {
    return { id: candidate.id, conflict: true, reason: 'identity_conflict' };
  }
  if (candidate) return { id: candidate.id, existing: true, conflict: false };
  return { id: null, existing: false, conflict: false };
}

async function createMedia(client, row) {
  const { rows: [created] } = await client.query(
    `INSERT INTO media (
       kind, title, release_date, runtime_minutes, release_year, original_title, source_type,
       imdb_rating_snapshot, imdb_votes_snapshot, imdb_url, genres, directors
     ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
     RETURNING id`,
    [
      row.mediaKind,
      row.title,
      row.releaseDate,
      row.runtimeMinutes,
      row.year,
      row.originalTitle,
      row.sourceType,
      row.imdbRating,
      row.imdbVotes,
      row.imdbUrl,
      row.genres.length ? row.genres : null,
      row.directors.length ? row.directors : null,
    ],
  );
  await client.query(
    `INSERT INTO media_identifiers (media_id, kind, provider, external_id)
     VALUES ($1,$2,'imdb',$3)`,
    [created.id, row.mediaKind, row.imdbId],
  );
  return created.id;
}

async function fillMissingMetadata(client, mediaId, row) {
  await client.query(
    `UPDATE media SET
       release_date = COALESCE(release_date, $1),
       runtime_minutes = COALESCE(runtime_minutes, $2),
       release_year = COALESCE(release_year, $3),
       original_title = COALESCE(original_title, $4),
       source_type = COALESCE(source_type, $5),
       imdb_rating_snapshot = COALESCE(imdb_rating_snapshot, $6),
       imdb_votes_snapshot = COALESCE(imdb_votes_snapshot, $7),
       imdb_url = COALESCE(imdb_url, $8),
       genres = CASE WHEN genres IS NULL OR cardinality(genres) = 0 THEN $9::text[] ELSE genres END,
       directors = CASE WHEN directors IS NULL OR cardinality(directors) = 0 THEN $10::text[] ELSE directors END
     WHERE id = $11`,
    [
      row.releaseDate,
      row.runtimeMinutes,
      row.year,
      row.originalTitle,
      row.sourceType,
      row.imdbRating,
      row.imdbVotes,
      row.imdbUrl,
      row.genres.length ? row.genres : null,
      row.directors.length ? row.directors : null,
      mediaId,
    ],
  );
  await client.query(
    `INSERT INTO media_identifiers (media_id, kind, provider, external_id)
     VALUES ($1,$2,'imdb',$3)
     ON CONFLICT (provider, kind, external_id) DO NOTHING`,
    [mediaId, row.mediaKind, row.imdbId],
  );
}

async function currentRating(client, profileId, mediaId) {
  const { rows } = await client.query(
    'SELECT rating FROM interaction_state WHERE profile_id = $1 AND media_id = $2',
    [profileId, mediaId],
  );
  return rows[0]?.rating ?? null;
}

async function storeImport(client, profileId, row, mediaId, status) {
  await client.query(
    `INSERT INTO personal_rating_imports (
       profile_id, media_id, provider, external_id, personal_rating, rated_at, source_row, source_hash, status
     ) VALUES ($1,$2,'imdb',$3,$4,$5,$6::jsonb,$7,$8)`,
    [profileId, mediaId, row.imdbId, row.personalRating, row.ratedAt, JSON.stringify(row.sourceRow), sourceHash(row), status],
  );
}

async function applyRating(client, profileId, mediaId, row) {
  const happenedAt = `${row.ratedAt}T00:00:00.000Z`;
  await client.query(
    `INSERT INTO interaction_events (
       profile_id, media_id, kind, occurred_at, source, context, idempotency_key
     ) VALUES ($1,$2,'rating_submitted',$3,'imdb-import',$4::jsonb,$5)
     ON CONFLICT (profile_id, idempotency_key) DO NOTHING`,
    [
      profileId,
      mediaId,
      happenedAt,
      JSON.stringify({ rating: row.personalRating, ratingDate: row.ratedAt, importProvider: 'imdb', imdbId: row.imdbId }),
      idempotencyUuid(profileId, row.imdbId),
    ],
  );
  await client.query(
    `INSERT INTO interaction_state (
       profile_id, media_id, favorite, liked, rating, rated_at, rating_source,
       watchlisted, not_interested, hidden, wants_to_rewatch, would_recommend,
       viewing_status, watch_count, rewatch_count, last_watched_at
     ) VALUES ($1,$2,false,false,$3,$4,'imdb-import',false,false,false,false,false,NULL,0,0,NULL)
     ON CONFLICT (profile_id, media_id) DO UPDATE SET
       rating = EXCLUDED.rating, rated_at = EXCLUDED.rated_at, rating_source = EXCLUDED.rating_source
     WHERE interaction_state.rating IS NULL`,
    [profileId, mediaId, row.personalRating, happenedAt],
  );
}

function printImportSummary(summary, mode) {
  console.log(`IMDb import (${mode})`);
  console.log('------------');
  console.log(`Total records:       ${summary.total}`);
  console.log(`Validated:           ${summary.validated}`);
  if (mode === 'dry-run') console.log(`Would import:        ${summary.toImport}`);
  else console.log(`Imported:            ${summary.imported}`);
  console.log(`Already present:     ${summary.alreadyPresent}`);
  console.log(`Conflicts:           ${summary.conflicts}`);
  console.log(`Failed:              ${summary.failed}`);
  console.log(`New catalog titles:  ${summary.newMedia}`);
  console.log(`Existing titles:     ${summary.existingMedia}`);
  console.log(`Ratings applied:     ${summary.ratingsApplied}`);
  console.log(`Manual ratings kept: ${summary.manualRatingsPreserved}`);
}

async function importRows(rows, profileUsername, mode) {
  const client = await connect();
  const summary = {
    total: rows.length, validated: rows.length, toImport: 0, imported: 0,
    alreadyPresent: 0, conflicts: 0, failed: 0, newMedia: 0,
    existingMedia: 0, ratingsApplied: 0, manualRatingsPreserved: 0,
  };
  try {
    const profileId = await targetProfile(client, profileUsername);
    await client.query('BEGIN');
    if (mode === 'apply') {
      await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`reprise-imdb-import:${profileId}`]);
      await client.query('SELECT id FROM profiles WHERE id = $1 FOR UPDATE', [profileId]);
    }

    for (const row of rows) {
      await client.query('SAVEPOINT imdb_import_row');
      try {
        if (mode === 'apply') {
          await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`reprise-imdb-id:${row.imdbId}`]);
        }
        const { rows: [previous] } = await client.query(
          `SELECT source_hash, status FROM personal_rating_imports
           WHERE profile_id = $1 AND provider = 'imdb' AND external_id = $2`,
          [profileId, row.imdbId],
        );
        if (previous) {
          if (previous.source_hash === sourceHash(row)) summary.alreadyPresent += 1;
          else summary.conflicts += 1;
          await client.query('RELEASE SAVEPOINT imdb_import_row');
          continue;
        }

        const match = await findMedia(client, row);
        if (match.conflict) {
          summary.conflicts += 1;
          if (mode === 'apply') await storeImport(client, profileId, row, null, match.reason);
          await client.query('RELEASE SAVEPOINT imdb_import_row');
          continue;
        }
        const mediaId = match.id ?? (mode === 'apply' ? await createMedia(client, row) : null);

        const existingRating = mediaId ? await currentRating(client, profileId, mediaId) : null;
        const status = existingRating === null ? 'imported' : 'manual_rating_preserved';

        if (mode === 'apply') {
          await fillMissingMetadata(client, mediaId, row);
          await storeImport(client, profileId, row, mediaId, status);
          if (existingRating === null) await applyRating(client, profileId, mediaId, row);
        }
        summary.toImport += 1;
        if (mode === 'apply') summary.imported += 1;
        if (match.existing) summary.existingMedia += 1;
        else if (mode === 'apply') summary.newMedia += 1;
        if (existingRating !== null) summary.manualRatingsPreserved += 1;
        else summary.ratingsApplied += 1;
        await client.query('RELEASE SAVEPOINT imdb_import_row');
      } catch (error) {
        await client.query('ROLLBACK TO SAVEPOINT imdb_import_row');
        await client.query('RELEASE SAVEPOINT imdb_import_row');
        summary.failed += 1;
        console.error(`IMDb ${row.imdbId}: ${error instanceof Error ? error.message : 'row failed'}`);
      }
    }

    await client.query(mode === 'dry-run' ? 'ROLLBACK' : 'COMMIT');
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw error;
  } finally {
    await client.end();
  }
  return summary;
}

async function profileStatus(profileUsername, unresolvedOnly = false) {
  const client = await connect();
  try {
    const profileId = await targetProfile(client, profileUsername);
    if (unresolvedOnly) {
      const { rows } = await client.query(
        `SELECT external_id, source_row->>'Title' AS title
         FROM personal_rating_imports
         WHERE profile_id = $1 AND provider = 'imdb' AND status = 'identity_conflict'
         ORDER BY external_id`,
        [profileId],
      );
      console.log(`Unresolved IMDb identities: ${rows.length}`);
      for (const row of rows) console.log(`${row.external_id} — ${row.title ?? '(title missing)'}`);
      return;
    }
    const { rows: [summary] } = await client.query(
      `SELECT count(*)::int AS total,
         count(*) FILTER (WHERE status = 'imported')::int AS imported,
         count(*) FILTER (WHERE status = 'manual_rating_preserved')::int AS manual_conflicts,
         count(*) FILTER (WHERE status = 'identity_conflict')::int AS unresolved
       FROM personal_rating_imports
       WHERE profile_id = $1 AND provider = 'imdb'`,
      [profileId],
    );
    console.log('IMDb import status');
    console.log('------------------');
    console.log(`Account:             ${profileUsername}`);
    console.log(`Records accounted:   ${summary.total}`);
    console.log(`Ratings imported:    ${summary.imported}`);
    console.log(`Manual ratings kept: ${summary.manual_conflicts}`);
    console.log(`Unresolved:          ${summary.unresolved}`);
  } finally {
    await client.end();
  }
}

async function main() {
  const [command, ...args] = process.argv.slice(2);
  if (!command || command === '--help') {
    console.log(usage);
    return;
  }
  const parsed = options(args);
  if (command === 'validate') {
    if (!parsed.file || parsed.profile || parsed.mode) throw new Error(usage);
    const { summary } = validateImdbCsv(await readInput(parsed.file));
    printCsvSummary(summary);
    return;
  }
  if (command === 'import') {
    if (!parsed.profile || !parsed.file || !['dry-run', 'apply'].includes(parsed.mode)) throw new Error(usage);
    const { rows, summary } = validateImdbCsv(await readInput(parsed.file));
    printCsvSummary(summary);
    printImportSummary(await importRows(rows, parsed.profile, parsed.mode), parsed.mode);
    return;
  }
  if (command === 'status' || command === 'unresolved') {
    if (!parsed.profile || parsed.file || parsed.mode) throw new Error(usage);
    await profileStatus(parsed.profile, command === 'unresolved');
    return;
  }
  throw new Error(usage);
}

main().catch(error => {
  console.error(error instanceof Error ? error.message : 'IMDb import failed.');
  process.exitCode = 1;
});
