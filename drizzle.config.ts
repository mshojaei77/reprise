import { defineConfig } from 'drizzle-kit';
import { databaseUrl } from './src/lib/db/url';

const url = databaseUrl();

export default defineConfig({
  dialect: 'postgresql',
  schema: './src/lib/db/schema.ts',
  out: './drizzle',
  dbCredentials: url ? { url } : undefined,
});
