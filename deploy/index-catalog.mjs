import { connect } from './database.mjs';

const { RECOMMENDER_URL, RECOMMENDER_API_TOKEN } = process.env;
if (!RECOMMENDER_URL || !RECOMMENDER_API_TOKEN) throw new Error('Recommender connection is not configured.');
const revision = 'c9745ed1d9f207416be6d2e6f8de32d1f16199bf';
const db = await connect();
let processed = 0;
try {
  for (;;) {
    const { rows } = await db.query(
      `SELECT m.id, left(concat_ws(E'\\n', m.title, nullif(m.overview, '')), 4000) AS source
       FROM media m LEFT JOIN media_embeddings e ON e.media_id = m.id AND e.model_revision = $1
       WHERE m.kind IN ('movie', 'series') AND nullif(btrim(m.overview), '') IS NOT NULL
         AND e.source_text IS DISTINCT FROM left(concat_ws(E'\\n', m.title, nullif(m.overview, '')), 4000)
       ORDER BY m.id LIMIT 16`, [revision],
    );
    if (!rows.length) break;
    const response = await fetch(new URL('/v1/embeddings', RECOMMENDER_URL), {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(120_000),
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${RECOMMENDER_API_TOKEN}` },
      body: JSON.stringify({ texts: rows.map(({ source }) => source) }),
    });
    if (!response.ok) throw new Error(`Local embedding service returned ${response.status}`);
    const { modelRevision, vectors } = await response.json();
    if (modelRevision !== revision || !Array.isArray(vectors) || vectors.length !== rows.length
      || vectors.some(vector => !Array.isArray(vector) || vector.length !== 384
        || vector.some(value => !Number.isFinite(value)))) throw new Error('Incompatible embedding response');
    for (const [index, row] of rows.entries()) {
      await db.query(
        `INSERT INTO media_embeddings (media_id, model_revision, source_text, embedding)
         VALUES ($1, $2, $3, $4::vector)
         ON CONFLICT (media_id, model_revision) DO UPDATE
         SET source_text = EXCLUDED.source_text, embedding = EXCLUDED.embedding`,
        [row.id, revision, row.source, JSON.stringify(vectors[index])],
      );
    }
    processed += rows.length;
  }
} finally {
  await db.end();
}
console.log(`Indexed ${processed} titles with revision ${revision}.`);
