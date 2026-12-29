export function databaseUrl() {
  if (process.env.DATABASE_URL) return process.env.DATABASE_URL;
  const { REPRISE_DB_HOST, POSTGRES_PASSWORD, REPRISE_DB_NAME = 'reprise' } = process.env;
  if (!REPRISE_DB_HOST || !POSTGRES_PASSWORD) return undefined;
  return `postgresql://reprise:${encodeURIComponent(POSTGRES_PASSWORD)}@${REPRISE_DB_HOST}:5432/${encodeURIComponent(REPRISE_DB_NAME)}`;
}
