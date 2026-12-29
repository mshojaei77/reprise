import pg from 'pg';

export async function connect() {
  const { DATABASE_URL, REPRISE_DB_HOST, POSTGRES_PASSWORD, REPRISE_DB_NAME = 'reprise' } = process.env;
  const connectionString = DATABASE_URL || (
    REPRISE_DB_HOST && POSTGRES_PASSWORD
      ? `postgresql://reprise:${encodeURIComponent(POSTGRES_PASSWORD)}@${REPRISE_DB_HOST}:5432/${encodeURIComponent(REPRISE_DB_NAME)}`
      : undefined
  );
  if (!connectionString) throw new Error('Database connection is not configured.');
  const client = new pg.Client({ connectionString });
  await client.connect();
  return client;
}
