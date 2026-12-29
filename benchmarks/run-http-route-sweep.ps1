$ErrorActionPreference = 'Stop'

$container = if ($env:WATCHIFY_WEB_CONTAINER) {
  $env:WATCHIFY_WEB_CONTAINER
} else {
  'reprise-personal-web-1'
}

$fixtureJson = @'
const { Client } = require('pg');
(async () => {
  const client = new Client({
    connectionString: process.env.DATABASE_URL ||
      `postgresql://reprise:${encodeURIComponent(process.env.POSTGRES_PASSWORD)}` +
      `@${process.env.REPRISE_DB_HOST || 'db'}:5432/${encodeURIComponent(process.env.REPRISE_DB_NAME || 'reprise')}`,
  });
  await client.connect();
  try {
    const result = await client.query(`SELECT
      (SELECT id FROM media WHERE kind = 'movie' ORDER BY id LIMIT 1) AS catalog_id,
      (SELECT external_id FROM media_identifiers WHERE provider = 'tmdb' AND kind = 'movie'
        AND external_id ~ '^[0-9]{1,10}$' ORDER BY media_id LIMIT 1) AS movie_id,
      (SELECT external_id FROM media_identifiers WHERE provider = 'tmdb' AND kind = 'series'
        AND external_id ~ '^[0-9]{1,10}$' ORDER BY media_id LIMIT 1) AS tv_id`);
    process.stdout.write(JSON.stringify(result.rows[0]));
  } finally {
    await client.end();
  }
})().catch(error => {
  console.error(JSON.stringify({ error: error.name, code: error.code || null }));
  process.exitCode = 1;
});
'@

$fixtureJson = $fixtureJson | docker exec -i $container node -
if ($LASTEXITCODE -ne 0) {
  throw "Could not read non-mutating route fixtures from web container '$container'."
}

$fixtures = $fixtureJson | ConvertFrom-Json
if (-not $fixtures.catalog_id -or -not $fixtures.movie_id -or -not $fixtures.tv_id) {
  throw 'The local catalog is missing a movie, TMDB movie, or TMDB series fixture.'
}

$env:WATCHIFY_BENCH_CATALOG_ID = $fixtures.catalog_id
$env:WATCHIFY_BENCH_MOVIE_ID = $fixtures.movie_id
$env:WATCHIFY_BENCH_TV_ID = $fixtures.tv_id

node (Join-Path $PSScriptRoot 'http-route-sweep.mjs')
exit $LASTEXITCODE
