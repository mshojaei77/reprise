import { sql } from 'drizzle-orm';
import { getDatabase } from '@/lib/db/connection';

export async function GET() {
  try {
    const database = getDatabase();
    if (database) {
      await database.execute(sql`select 1`);
      return Response.json({ status: 'ok' });
    }
  } catch {
    // Keep connection errors private.
  }
  return Response.json({ status: 'unavailable' }, { status: 503 });
}
