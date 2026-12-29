import { readFile } from 'node:fs/promises';
import { parse } from 'csv-parse/sync';
import { connect } from './database.mjs';

const [format, filename] = process.argv.slice(2);
const formats = new Set(['csv', 'json', 'imdb', 'letterboxd', 'trakt']);
const kinds = ['movie', 'series', 'season', 'episode'];
if (!formats.has(format) || !filename) throw new Error('Usage: import-catalog.mjs <csv|json|imdb|letterboxd|trakt> <path|->');
let input;
if (filename === '-') {
  process.stdin.setEncoding('utf8');
  input = '';
  for await (const chunk of process.stdin) input += chunk;
} else {
  input = await readFile(filename, 'utf8');
}
const records = ['json', 'trakt'].includes(format)
  ? JSON.parse(input.replace(/^\uFEFF/, ''))
  : parse(input, { bom: true, columns: true, skip_empty_lines: true });
if (!Array.isArray(records)) throw new Error('Expected an array of records.');

function normalize(row) {
  if (format === 'imdb') {
    const type = String(row['Title Type']).toLowerCase();
    const movie = ['movie', 'tvmovie', 'tv movie', 'short', 'video'].includes(type);
    if (!movie && !['tvseries', 'tv series', 'tvminiseries', 'tv mini series'].includes(type)) {
      throw new Error(`Unsupported IMDb title type: ${type}`);
    }
    return { id: row.Const, kind: movie ? 'movie' : 'series', title: row.Title, releaseDate: row['Release Date'] };
  }
  if (format === 'letterboxd') {
    return { id: row['Letterboxd URI'], kind: 'movie', title: row.Name };
  }
  if (format === 'trakt') {
    const item = row.movie ?? row.show;
    return { id: item?.ids?.trakt, kind: row.movie ? 'movie' : 'series', title: item?.title };
  }
  return row;
}

const provider = ['json', 'csv'].includes(format) ? 'local' : format;
function tags(input) {
  if (input == null || input === '') return null;
  const values = typeof input === 'string' ? input.split('|') : input;
  if (!Array.isArray(values) || values.length > 50 || values.some(value =>
    typeof value !== 'string' || !value.trim() || value.trim().length > 100)) {
    throw new Error('Invalid catalog metadata list');
  }
  return [...new Set(values.map(value => value.trim()))];
}
function aggregate(value, max, integer = false) {
  if (value == null || value === '') return null;
  const parsed = Number(value);
  if (!['string', 'number'].includes(typeof value) || !Number.isFinite(parsed) ||
      parsed < 0 || parsed > max || (integer && !Number.isInteger(parsed))) throw new Error('Invalid community rating or vote count');
  return parsed;
}
const entries = records.map((row, i) => {
  const entry = normalize(row);
  if (!entry || !['string', 'number'].includes(typeof entry.id) || !String(entry.id).trim()
    || !kinds.includes(entry.kind) || typeof entry.title !== 'string'
    || !entry.title.trim() || entry.title.trim().length > 200) throw new Error(`Invalid title at row ${i + 1}`);
  return { ...entry, id: String(entry.id).trim(), title: entry.title.trim() };
}).sort((a, b) => kinds.indexOf(a.kind) - kinds.indexOf(b.kind));

const db = await connect();
try {
  await db.query('BEGIN');
  await db.query("SELECT pg_advisory_xact_lock(hashtext('reprise-catalog-import'))");
  for (const entry of entries) {
    const parentKind = entry.kind === 'season' ? 'series' : entry.kind === 'episode' ? 'season' : null;
    let parentId = null;
    if (parentKind) {
      const { rows: [parent] } = await db.query(
        'SELECT media_id FROM media_identifiers WHERE provider = $1 AND kind = $2 AND external_id = $3',
        [provider, parentKind, String(entry.parentId)],
      );
      if (!parent || !Number.isInteger(Number(entry.ordinal)) || entry.ordinal == null || entry.ordinal === '') {
        throw new Error(`Missing parent or ordinal for ${entry.kind} ${entry.id}`);
      }
      parentId = parent.media_id;
    }
    const { rows: [existing] } = await db.query(
      'SELECT media_id FROM media_identifiers WHERE provider = $1 AND kind = $2 AND external_id = $3',
      [provider, entry.kind, entry.id],
    );
    const values = [entry.title, entry.overview || null, entry.releaseDate || null, entry.runtimeMinutes || null,
      parentId, parentKind, parentKind ? Number(entry.ordinal) : null, entry.kind,
      typeof entry.language === 'string' ? entry.language.trim().slice(0, 40) || null : null,
      ...['genres', 'directors', 'actors', 'themes', 'moods'].map(key => tags(entry[key])),
      aggregate(entry.communityRating, 10), aggregate(entry.communityVotes, 2147483647, true)];
    if (existing) {
      await db.query(
        `UPDATE media SET title=$1, overview=coalesce($2, overview), release_date=coalesce($3, release_date),
         runtime_minutes=coalesce($4, runtime_minutes), parent_id=$5, parent_kind=$6, ordinal=$7,
         language=coalesce($9, language), genres=coalesce($10, genres), directors=coalesce($11, directors),
         actors=coalesce($12, actors), themes=coalesce($13, themes), moods=coalesce($14, moods),
         community_rating=coalesce($15, community_rating), community_votes=coalesce($16, community_votes)
         WHERE kind=$8 AND id=$17`, [...values, existing.media_id],
      );
    } else {
      const { rows: [media] } = await db.query(
        `INSERT INTO media (title, overview, release_date, runtime_minutes, parent_id, parent_kind, ordinal, kind,
                            language, genres, directors, actors, themes, moods, community_rating, community_votes)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16) RETURNING id`, values,
      );
      await db.query('INSERT INTO media_identifiers (media_id, kind, provider, external_id) VALUES ($1,$2,$3,$4)',
        [media.id, entry.kind, provider, entry.id]);
    }
  }
  await db.query('COMMIT');
  console.log(`Imported ${entries.length} catalog entries (${format}).`);
} catch (error) {
  await db.query('ROLLBACK');
  throw error;
} finally {
  await db.end();
}
