import 'server-only';

import { drizzle } from 'drizzle-orm/node-postgres';
import { databaseUrl } from './url';

let database: ReturnType<typeof drizzle> | undefined;

export function getDatabase() {
  const url = databaseUrl();
  if (!url) return undefined;
  database ??= drizzle({ connection: { connectionString: url, connectionTimeoutMillis: 5000, max: 5 } });
  return database;
}
