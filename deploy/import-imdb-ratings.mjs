import { createHash, randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { validateImdbCsv } from '../src/lib/imdb/csv.ts';
import {
  planRatingReconciliation, snapshotIdentityMatches, snapshotRetryDecision,
  validateRatingImportRequest,
} from '../src/lib/imdb/reconciliation.ts';
import { ratingImportStateFingerprint } from '../src/lib/imdb/state-fingerprint.ts';
import { connect } from './database.mjs';

const usage = `IMDb rating import
  node --experimental-strip-types deploy/import-imdb-ratings.mjs validate <csv-path|->
  node --experimental-strip-types deploy/import-imdb-ratings.mjs import --profile <username> --mode <complete|partial> --preview [--exact-mirror-local-only] <csv-path|->
  node --experimental-strip-types deploy/import-imdb-ratings.mjs import --profile <username> --mode <complete|partial> --apply --operation-id <uuid> [--confirm-complete] [--exact-mirror-local-only --confirm-exact-mirror] <csv-path|->
  node --experimental-strip-types deploy/import-imdb-ratings.mjs status --profile <username>
  node --experimental-strip-types deploy/import-imdb-ratings.mjs unresolved --profile <username>`;

function options(args) {
  const result = {
    profile: '', action: '', importMode: '', operationId: '', file: '',
    exactMirrorLocalOnly: false, confirmComplete: false, confirmExactMirror: false, json: false,
  };
  for (let index = 0; index < args.length; index += 1) {
    const value = args[index];
    if (value === '--profile') result.profile = args[++index] ?? '';
    else if (value === '--mode') result.importMode = args[++index] ?? '';
    else if (value === '--operation-id') result.operationId = args[++index] ?? '';
    else if (value === '--preview' || value === '--dry-run' || value === '--apply') {
      if (result.action) throw new Error('Choose exactly one of --preview or --apply.');
      result.action = value === '--apply' ? 'apply' : 'preview';
    } else if (value === '--exact-mirror-local-only') result.exactMirrorLocalOnly = true;
    else if (value === '--confirm-complete') result.confirmComplete = true;
    else if (value === '--confirm-exact-mirror') result.confirmExactMirror = true;
    else if (value === '--json') result.json = true;
    else if (value.startsWith('--')) throw new Error(`Unknown option: ${value}`);
    else if (!result.file) result.file = value;
    else throw new Error('Unexpected extra argument.');
  }
  if (result.importMode && !['complete', 'partial'].includes(result.importMode)) {
    throw new Error('Import mode must be complete or partial.');
  }
  if (result.exactMirrorLocalOnly && result.importMode !== 'complete') {
    throw new Error('--exact-mirror-local-only requires --mode complete.');
  }
  if (result.confirmComplete && result.action !== 'apply') {
    throw new Error('--confirm-complete is only valid with --apply.');
  }
  if (result.confirmExactMirror && result.action !== 'apply') {
    throw new Error('--confirm-exact-mirror is only valid with --apply.');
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
  console.log(`Average rating:      ${summary.averageRating === null ? 'n/a' : `${summary.averageRating}/10`}`);
  console.log(`Median rating:       ${summary.medianRating === null ? 'n/a' : `${summary.medianRating}/10`}`);
  console.log(`Ratings 8–10:        ${summary.rated8To10}`);
  console.log(`Ratings 9–10:        ${summary.rated9To10}`);
  console.log(`Ratings 1–4:         ${summary.rated1To4}`);
  console.log(`Rating dates:        ${summary.earliestRatingDate ?? 'none'} to ${summary.latestRatingDate ?? 'none'}`);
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

function idempotencyUuid(...parts) {
  const bytes = createHash('sha256').update(`watchify:rating-import:${parts.join(':')}`).digest().subarray(0, 16);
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

const PROVIDER = 'imdb';
const SOURCE_ACCOUNT = 'default';
const IMPORT_SOURCE = `${PROVIDER}-import:${SOURCE_ACCOUNT}`;

async function lockProfile(client, profileId) {
  await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`watchify-rating-import:${profileId}`]);
  const { rows } = await client.query('SELECT id FROM profiles WHERE id = $1 FOR UPDATE', [profileId]);
  if (!rows.length) throw new Error('The requested profile is unavailable.');
}

async function importState(client, profileId) {
  const [{ rows: previousSource }, { rows: current }] = await Promise.all([
    client.query(
      `SELECT canonical_title_id AS "titleId", personal_rating AS rating,
         external_title_id AS "externalTitleId", source_hash AS "sourceHash"
       FROM rating_import_source_state
       WHERE profile_id = $1 AND provider = $2 AND source_account = $3
       ORDER BY canonical_title_id`,
      [profileId, PROVIDER, SOURCE_ACCOUNT],
    ),
    client.query(
      `SELECT state.media_id AS "titleId", state.rating, state.rating_source AS source,
         state.rating_revision AS "ratingRevision", state.viewing_status AS "viewingStatus",
         title.kind AS "mediaKind"
       FROM interaction_state AS state
       JOIN media AS title ON title.id = state.media_id
       WHERE state.profile_id = $1
       ORDER BY state.media_id`,
      [profileId],
    ),
  ]);
  return { previousSource, current };
}

async function resolveRows(client, rows) {
  const matches = [];
  for (const row of rows) matches.push({ row, match: await findMedia(client, row) });
  const counts = new Map();
  for (const entry of matches) {
    if (entry.match.id && !entry.match.conflict) {
      counts.set(entry.match.id, (counts.get(entry.match.id) ?? 0) + 1);
    }
  }
  for (const entry of matches) {
    if (entry.match.id && counts.get(entry.match.id) > 1) {
      entry.match = { ...entry.match, conflict: true, reason: 'duplicate_canonical_identity' };
    }
  }
  return matches;
}

function makePlan(rows, matches, state, importMode, exactMirrorLocalOnly) {
  const conflicts = matches.filter(entry => entry.match.conflict).length;
  const incoming = matches.flatMap(({ row, match }) => match.conflict ? [] : [{
    titleId: match.id ?? `new:${row.imdbId}`,
    rating: row.personalRating,
    externalTitleId: row.imdbId,
  }]);
  const plan = planRatingReconciliation({
    mode: importMode,
    identityComplete: conflicts === 0,
    scopeSource: IMPORT_SOURCE,
    previousSource: state.previousSource,
    current: state.current,
    incoming,
    exactMirrorLocalOnly,
  });
  return { plan, conflicts };
}

async function persistSnapshotItems(client, snapshotId, matches) {
  await client.query('DELETE FROM rating_import_snapshot_items WHERE snapshot_id = $1', [snapshotId]);
  for (const { row, match } of matches) {
    await client.query(
      `INSERT INTO rating_import_snapshot_items (
         snapshot_id, canonical_title_id, external_title_id, imported_rating,
         original_rating_date, source_provenance, identity_status
       ) VALUES ($1,$2,$3,$4,$5,$6::jsonb,$7)`,
      [
        snapshotId, match.conflict ? null : match.id, row.imdbId, row.personalRating,
        row.ratedAt, JSON.stringify(row.sourceRow),
        match.conflict ? 'conflict' : match.id ? 'matched' : 'new',
      ],
    );
  }
}

function summaryForPlan(plan, conflicts, fingerprint) {
  return {
    ...plan.summary,
    identityConflicts: conflicts,
    identityComplete: conflicts === 0,
    planHash: fingerprint,
  };
}

function printImportSummary({ action, operationId, snapshotStatus, rows, summary }) {
  console.log(`IMDb rating import (${action})`);
  console.log('--------------------------');
  console.log(`Operation ID:        ${operationId}`);
  console.log(`Snapshot status:     ${snapshotStatus}`);
  console.log(`Rows:                ${rows}`);
  console.log(`Additions:           ${summary.additions ?? 0}`);
  console.log(`Updates:             ${summary.updates ?? 0}`);
  console.log(`Removals:            ${summary.removals ?? 0}`);
  console.log(`Local edits replaced:${summary.localEditsOverwritten ?? 0}`);
  console.log(`Local-only preserved:${summary.localOnlyPreserved ?? 0}`);
  console.log(`Other-source kept:   ${summary.outOfScopePreserved ?? 0}`);
  console.log(`Identity conflicts:  ${summary.identityConflicts ?? 0}`);
  if (summary.identityConflicts) {
    console.log('A complete-snapshot removal is blocked until every row has a safe catalog identity.');
  }
}

async function storeUnresolvedImport(client, profileId, snapshotId, row) {
  await client.query(
    `INSERT INTO personal_rating_imports (
       profile_id, media_id, provider, external_id, personal_rating, rated_at,
       source_row, source_hash, source_snapshot_id, status
     ) VALUES ($1,NULL,$2,$3,$4,$5,$6::jsonb,$7,$8,'identity_conflict')
      ON CONFLICT (profile_id, provider, external_id) DO UPDATE SET
        personal_rating = EXCLUDED.personal_rating,
        rated_at = EXCLUDED.rated_at,
        source_row = EXCLUDED.source_row,
        source_hash = EXCLUDED.source_hash,
        source_snapshot_id = EXCLUDED.source_snapshot_id,
        status = 'identity_conflict'
      `,
    [profileId, PROVIDER, row.imdbId, row.personalRating, row.ratedAt,
      JSON.stringify(row.sourceRow), sourceHash(row), snapshotId],
  );
}

async function storeImport(client, profileId, snapshotId, row, mediaId) {
  await client.query(
    `INSERT INTO personal_rating_imports (
       profile_id, media_id, provider, external_id, personal_rating, rated_at,
       source_row, source_hash, source_snapshot_id, status
     ) VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb,$8,$9,'imported')
     ON CONFLICT (profile_id, provider, external_id) DO UPDATE SET
       media_id = EXCLUDED.media_id,
       personal_rating = EXCLUDED.personal_rating,
       rated_at = EXCLUDED.rated_at,
       source_row = EXCLUDED.source_row,
       source_hash = EXCLUDED.source_hash,
       source_snapshot_id = EXCLUDED.source_snapshot_id,
       status = 'imported'`,
    [profileId, mediaId, PROVIDER, row.imdbId, row.personalRating, row.ratedAt,
      JSON.stringify(row.sourceRow), sourceHash(row), snapshotId],
  );
}

async function appendImportEvent(client, profileId, mediaId, kind, occurredAt, context, key) {
  const { rows } = await client.query(
    `INSERT INTO interaction_events (
       profile_id, media_id, kind, occurred_at, source, context, idempotency_key
     ) VALUES ($1,$2,$3,$4,$5,$6::jsonb,$7)
     ON CONFLICT (profile_id, idempotency_key) DO NOTHING
     RETURNING id`,
    [profileId, mediaId, kind, occurredAt, IMPORT_SOURCE, JSON.stringify(context), key],
  );
  if (!rows.length) throw new Error('An import interaction already exists without its matching applied snapshot.');
}

async function applyRatingMutation(client, profileId, snapshotId, operationId, title, previous, desiredRating, row) {
  const current = previous?.rating ?? null;
  if (current === desiredRating) return false;
  const now = new Date();
  const occurredAt = desiredRating === null
    ? now.toISOString()
    : `${row.ratedAt}T00:00:00.000Z`;
  const context = {
    importProvider: PROVIDER,
    sourceAccount: SOURCE_ACCOUNT,
    snapshotId,
    operationId,
    externalId: row?.imdbId ?? null,
    previousRating: current,
    rating: desiredRating,
    ratingDate: desiredRating === null ? null : row.ratedAt,
    replaceRatingDate: desiredRating !== null,
  };
  const needsDropStatusRemoval = desiredRating !== null &&
    title.mediaKind === 'series' && previous?.viewingStatus === 'abandoned' && desiredRating > 4;
  const needsWatchedStatusRemoval = desiredRating === null &&
    (previous?.viewingStatus === 'finished' ||
      (title.mediaKind === 'series' && previous?.viewingStatus === 'abandoned'));
  if (needsDropStatusRemoval || needsWatchedStatusRemoval) {
    await appendImportEvent(
      client, profileId, title.titleId, 'watch_status_removed', now.toISOString(),
      { ...context, reason: 'rating-import-no-longer-matches-viewing-status' },
      idempotencyUuid(snapshotId, title.titleId, 'watch-status-removed'),
    );
  }
  const kind = desiredRating === null ? 'rating_removed'
    : current === null ? 'rating_submitted' : 'rating_updated';
  const eventKey = idempotencyUuid(snapshotId, title.titleId, kind);
  await appendImportEvent(
    client, profileId, title.titleId, kind, occurredAt, context,
    eventKey,
  );

  if (desiredRating === null) {
    await client.query(
      `UPDATE interaction_state SET
         rating = NULL, rated_at = NULL, rating_source = NULL, rating_updated_at = NULL,
         rating_revision = rating_revision + 1,
         viewing_status = CASE WHEN $3::boolean THEN NULL ELSE viewing_status END
       WHERE profile_id = $1 AND media_id = $2`,
      [profileId, title.titleId, needsWatchedStatusRemoval],
    );
    return true;
  }
  const { rows: [event] } = await client.query(
    `SELECT recorded_at FROM interaction_events
     WHERE profile_id = $1 AND idempotency_key = $2`,
    [profileId, eventKey],
  );
  await client.query(
    `INSERT INTO interaction_state (
       profile_id, media_id, favorite, liked, rating, rated_at, rating_source, rating_updated_at,
       watchlisted, not_interested, hidden, wants_to_rewatch, would_recommend,
       viewing_status, watch_count, rewatch_count, rating_revision
     ) VALUES ($1,$2,false,false,$3,$4,$5,$6,false,false,false,false,false,NULL,0,0,1)
     ON CONFLICT (profile_id, media_id) DO UPDATE SET
       rating = EXCLUDED.rating,
       rated_at = EXCLUDED.rated_at,
       rating_source = EXCLUDED.rating_source,
       rating_updated_at = EXCLUDED.rating_updated_at,
       rating_revision = interaction_state.rating_revision + 1,
       viewing_status = CASE WHEN $7::boolean THEN NULL ELSE interaction_state.viewing_status END`,
    [profileId, title.titleId, desiredRating, occurredAt, IMPORT_SOURCE, event?.recorded_at ?? now,
      needsDropStatusRemoval],
  );
  return true;
}

async function updateAcknowledgements(client, profileId, rows, mode, snapshotId, stateByMedia, incomingByMedia) {
  const ids = [...new Set([...incomingByMedia.keys(), ...rows.map(row => row.titleId)])];
  if (!ids.length) return;
  const { rows: acknowledgements } = await client.query(
    `SELECT media_id, desired_rating, acknowledged_rating_revision
     FROM rating_sync_acknowledgements
     WHERE profile_id = $1 AND destination_source = 'imdb' AND media_id = ANY($2::uuid[])`,
    [profileId, ids],
  );
  for (const ack of acknowledgements) {
    const incoming = incomingByMedia.get(ack.media_id);
    const omitted = mode === 'complete' && !incoming;
    if (!incoming && !omitted) continue;
    const expected = incoming ? incoming.personalRating : null;
    const state = stateByMedia.get(ack.media_id);
    const revision = state?.ratingRevision ?? 0;
    const verified = ack.desired_rating === expected && ack.acknowledged_rating_revision === revision;
    await client.query(
      `UPDATE rating_sync_acknowledgements
       SET verification_status = $3, verified_snapshot_id = $4
       WHERE profile_id = $1 AND media_id = $2 AND destination_source = 'imdb'`,
      [profileId, ack.media_id, verified ? 'verified' : 'discrepancy', verified ? snapshotId : null],
    );
  }
}

async function importRows(rows, profileUsername, input) {
  const client = await connect();
  const operationId = input.operationId || randomUUID();
  const checksum = input.fileChecksum;
  const request = {
    fileChecksum: checksum,
    importMode: input.importMode,
    exactMirrorLocalOnly: input.exactMirrorLocalOnly,
  };
  try {
    const profileId = await targetProfile(client, profileUsername);
    await client.query('BEGIN');
    await lockProfile(client, profileId);
    const { rows: [existing] } = await client.query(
      `SELECT * FROM rating_import_snapshots
       WHERE profile_id = $1 AND provider = $2 AND source_account = $3 AND operation_id = $4
       FOR UPDATE`,
      [profileId, PROVIDER, SOURCE_ACCOUNT, operationId],
    );
    const retry = snapshotRetryDecision(existing ? {
      fileChecksum: existing.file_checksum,
      importMode: existing.import_mode,
      exactMirrorLocalOnly: existing.exact_mirror_local_only,
      reconciliationStatus: existing.reconciliation_status,
    } : null, request);
    if (retry === 'already-applied') {
      await client.query('COMMIT');
      return {
        action: input.action, operationId, snapshotStatus: 'already applied',
        rows: rows.length, summary: existing.summary,
      };
    }

    const state = await importState(client, profileId);
    const fingerprint = ratingImportStateFingerprint(state);
    if (input.action === 'preview') {
      if (existing?.reconciliation_status === 'previewed' &&
          existing.summary?.planHash !== fingerprint) {
        throw new Error('Ratings or viewing status changed since this preview. Run a fresh preview with a new operation ID.');
      }
      const matches = await resolveRows(client, rows);
      const { plan, conflicts } = makePlan(rows, matches, state,
        input.importMode, input.exactMirrorLocalOnly);
      const summary = summaryForPlan(plan, conflicts, fingerprint);
      let snapshotId = existing?.id;
      if (existing) {
        await client.query(
          `UPDATE rating_import_snapshots SET reconciliation_status = 'previewed',
             validation_status = 'validated', summary = $2::jsonb, applied_at = NULL
           WHERE id = $1`,
          [snapshotId, JSON.stringify(summary)],
        );
      } else {
        const { rows: [created] } = await client.query(
          `INSERT INTO rating_import_snapshots (
             profile_id, provider, source_account, operation_id, import_mode,
             exact_mirror_local_only, file_checksum, validation_status, reconciliation_status, summary
           ) VALUES ($1,$2,$3,$4,$5,$6,$7,'validated','previewed',$8::jsonb)
           RETURNING id`,
          [profileId, PROVIDER, SOURCE_ACCOUNT, operationId, input.importMode,
            input.exactMirrorLocalOnly, checksum, JSON.stringify(summary)],
        );
        snapshotId = created.id;
      }
      await persistSnapshotItems(client, snapshotId, matches);
      await client.query('COMMIT');
      return { action: input.action, operationId, snapshotStatus: 'previewed', rows: rows.length, summary };
    }

    if (!existing) throw new Error('No matching preview exists. Preview this exact file and mode before applying it.');
    if (existing.reconciliation_status !== 'previewed') {
      throw new Error(`This operation is ${existing.reconciliation_status}; create a fresh preview before applying.`);
    }
    if (existing.summary?.planHash !== fingerprint) {
      throw new Error('Ratings or viewing status changed since this preview. Run a fresh preview with a new operation ID.');
    }
    const matches = await resolveRows(client, rows);
    const { rows: previewIdentityRows } = await client.query(
      `SELECT canonical_title_id AS "canonicalTitleId",
         external_title_id AS "externalTitleId", identity_status AS "identityStatus"
       FROM rating_import_snapshot_items
       WHERE snapshot_id = $1
       ORDER BY external_title_id`,
      [existing.id],
    );
    const resolvedIdentities = matches.map(({ row, match }) => ({
      externalTitleId: row.imdbId,
      canonicalTitleId: match.conflict ? null : match.id,
      identityStatus: match.conflict ? 'conflict' : match.id ? 'matched' : 'new',
    }));
    if (!snapshotIdentityMatches(previewIdentityRows, resolvedIdentities)) {
      throw new Error('IMDb identity mappings changed since this preview. Run a fresh preview with a new operation ID.');
    }
    const { plan: previewPlan, conflicts } = makePlan(rows, matches, state,
      input.importMode, input.exactMirrorLocalOnly);
    if (conflicts) {
      const failedSummary = summaryForPlan(previewPlan, conflicts, fingerprint);
      await persistSnapshotItems(client, existing.id, matches);
      for (const { row, match } of matches) if (match.conflict) {
        await storeUnresolvedImport(client, profileId, existing.id, row);
      }
      await client.query(
        `UPDATE rating_import_snapshots SET reconciliation_status = 'failed', summary = $2::jsonb
         WHERE id = $1`,
        [existing.id, JSON.stringify(failedSummary)],
      );
      await client.query('COMMIT');
      return { action: input.action, operationId, snapshotStatus: 'failed', rows: rows.length, summary: failedSummary };
    }

    const mapped = [];
    for (const { row, match } of matches) {
      const mediaId = match.id ?? await createMedia(client, row);
      await fillMissingMetadata(client, mediaId, row);
      mapped.push({ row, mediaId, mediaKind: row.mediaKind });
      await client.query(
        `UPDATE rating_import_snapshot_items
         SET canonical_title_id = $3, identity_status = 'matched'
         WHERE snapshot_id = $1 AND external_title_id = $2`,
        [existing.id, row.imdbId, mediaId],
      );
    }
    const afterState = await importState(client, profileId);
    const incoming = mapped.map(({ row, mediaId }) => ({
      titleId: mediaId, rating: row.personalRating, externalTitleId: row.imdbId,
    }));
    const plan = planRatingReconciliation({
      mode: input.importMode,
      scopeSource: IMPORT_SOURCE,
      previousSource: afterState.previousSource,
      current: afterState.current,
      incoming,
      exactMirrorLocalOnly: input.exactMirrorLocalOnly,
    });
    const planSummary = plan.summary;
    const currentByMedia = new Map(afterState.current.map(stateRow => [stateRow.titleId, stateRow]));
    const mediaById = new Map(mapped.map(item => [item.mediaId, item]));
    const incomingByMedia = new Map(mapped.map(item => [item.mediaId, item.row]));
    let ratingsApplied = 0;
    for (const item of mapped) {
      const previous = currentByMedia.get(item.mediaId);
      await storeImport(client, profileId, existing.id, item.row, item.mediaId);
      await client.query(
        `INSERT INTO rating_import_source_state (
           profile_id, provider, source_account, canonical_title_id, external_title_id,
           personal_rating, rated_at, source_snapshot_id, source_hash, source_provenance
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::jsonb)
         ON CONFLICT (profile_id, provider, source_account, canonical_title_id) DO UPDATE SET
           external_title_id = EXCLUDED.external_title_id,
           personal_rating = EXCLUDED.personal_rating,
           rated_at = EXCLUDED.rated_at,
           source_snapshot_id = EXCLUDED.source_snapshot_id,
           source_hash = EXCLUDED.source_hash,
           source_provenance = EXCLUDED.source_provenance,
           updated_at = now()`,
        [profileId, PROVIDER, SOURCE_ACCOUNT, item.mediaId, item.row.imdbId,
          item.row.personalRating, item.row.ratedAt, existing.id, sourceHash(item.row),
          JSON.stringify(item.row.sourceRow)],
      );
      if (previous?.rating !== item.row.personalRating) {
        await applyRatingMutation(
          client, profileId, existing.id, operationId,
          { titleId: item.mediaId, mediaKind: item.mediaKind },
          previous, item.row.personalRating, item.row,
        );
        ratingsApplied += 1;
      }
    }

    if (input.importMode === 'complete') {
      const externalIds = mapped.map(item => item.row.imdbId);
      for (const change of plan.rows.filter(item => item.operation === 'remove')) {
        const stateRow = currentByMedia.get(change.titleId);
        const title = mediaById.get(change.titleId) ?? {
          titleId: change.titleId,
          mediaKind: stateRow?.mediaKind,
        };
        const importOwned = stateRow?.source === IMPORT_SOURCE || stateRow?.source === 'imdb-import';
        const shouldRemove = input.exactMirrorLocalOnly || importOwned || !/-import(?::|$)/.test(stateRow?.source ?? '');
        if (shouldRemove && stateRow?.rating != null) {
          const syntheticRow = { imdbId: stateRow.titleId, ratedAt: new Date().toISOString().slice(0, 10) };
          await applyRatingMutation(client, profileId, existing.id, operationId, title, stateRow, null, syntheticRow);
          ratingsApplied += 1;
        }
      }
      await client.query(
        `DELETE FROM rating_import_source_state
         WHERE profile_id = $1 AND provider = $2 AND source_account = $3
           AND NOT (external_title_id = ANY($4::text[]))`,
        [profileId, PROVIDER, SOURCE_ACCOUNT, externalIds],
      );
    }

    const { rows: stateRows } = await client.query(
      `SELECT media_id AS "titleId", rating, rating_source AS source,
         rating_revision AS "ratingRevision", viewing_status AS "viewingStatus",
         kind AS "mediaKind"
       FROM interaction_state JOIN media ON media.id = interaction_state.media_id
       WHERE interaction_state.profile_id = $1`,
      [profileId],
    );
    const finalState = new Map(stateRows.map(stateRow => [stateRow.titleId, stateRow]));
    const finalSummary = {
      ...planSummary,
      identityConflicts: 0,
      identityComplete: true,
      ratingsApplied,
    };
    await updateAcknowledgements(
      client, profileId, plan.rows, input.importMode, existing.id, finalState, incomingByMedia,
    );
    await client.query(
      `UPDATE rating_import_snapshots SET reconciliation_status = 'applied',
         summary = $2::jsonb, applied_at = now()
       WHERE id = $1`,
      [existing.id, JSON.stringify(finalSummary)],
    );
    await client.query('COMMIT');
    return { action: input.action, operationId, snapshotStatus: 'applied', rows: rows.length, summary: finalSummary };
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw error;
  } finally {
    await client.end();
  }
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
         count(*) FILTER (WHERE status = 'identity_conflict')::int AS unresolved
       FROM personal_rating_imports
       WHERE profile_id = $1 AND provider = 'imdb'`,
      [profileId],
    );
    const { rows: [latest] } = await client.query(
      `SELECT import_mode, reconciliation_status, applied_at
       FROM rating_import_snapshots
       WHERE profile_id = $1 AND provider = $2 AND source_account = $3
       ORDER BY created_at DESC LIMIT 1`,
      [profileId, PROVIDER, SOURCE_ACCOUNT],
    );
    console.log('IMDb import status');
    console.log('------------------');
    console.log(`Account:             ${profileUsername}`);
    console.log(`Records accounted:   ${summary.total}`);
    console.log(`Ratings imported:    ${summary.imported}`);
    console.log(`Unresolved:          ${summary.unresolved}`);
    console.log(`Latest snapshot:     ${latest
      ? `${latest.import_mode} · ${latest.reconciliation_status}${latest.applied_at ? ` · ${latest.applied_at.toISOString()}` : ''}`
      : 'none'}`);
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
    if (!parsed.file || parsed.profile || parsed.action || parsed.importMode || parsed.operationId ||
        parsed.exactMirrorLocalOnly || parsed.confirmComplete || parsed.confirmExactMirror || parsed.json) throw new Error(usage);
    const { summary } = validateImdbCsv(await readInput(parsed.file));
    if (!parsed.json) printCsvSummary(summary);
    return;
  }
  if (command === 'import') {
    if (!parsed.profile || !parsed.file || !parsed.action || !parsed.importMode) throw new Error(usage);
    if (parsed.operationId && !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(parsed.operationId)) {
      throw new Error('--operation-id must be a UUID.');
    }
    if (parsed.action === 'preview' && !parsed.operationId) {
      parsed.operationId = randomUUID();
    }
    validateRatingImportRequest({
      action: parsed.action,
      importMode: parsed.importMode,
      operationId: parsed.operationId,
      exactMirrorLocalOnly: parsed.exactMirrorLocalOnly,
      confirmComplete: parsed.confirmComplete,
      confirmExactMirror: parsed.confirmExactMirror,
    });
    const raw = await readInput(parsed.file);
    const { rows, summary } = validateImdbCsv(raw);
    if (!parsed.json) printCsvSummary(summary);
    const result = await importRows(rows, parsed.profile, {
      action: parsed.action,
      importMode: parsed.importMode,
      operationId: parsed.operationId,
      exactMirrorLocalOnly: parsed.exactMirrorLocalOnly,
      fileChecksum: createHash('sha256').update(raw).digest('hex'),
    });
    if (parsed.json) console.log(JSON.stringify({ validation: summary, ...result }));
    else printImportSummary(result);
    return;
  }
  if (command === 'status' || command === 'unresolved') {
    if (!parsed.profile || parsed.file || parsed.action || parsed.importMode || parsed.operationId ||
        parsed.exactMirrorLocalOnly || parsed.confirmComplete || parsed.confirmExactMirror || parsed.json) throw new Error(usage);
    await profileStatus(parsed.profile, command === 'unresolved');
    return;
  }
  throw new Error(usage);
}

main().catch(error => {
  console.error(error instanceof Error ? error.message : 'IMDb import failed.');
  process.exitCode = 1;
});
