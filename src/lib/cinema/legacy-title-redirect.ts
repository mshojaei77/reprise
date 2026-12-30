import 'server-only';

import { and, eq } from 'drizzle-orm';
import { notFound, permanentRedirect } from 'next/navigation';
import { getDatabase } from '@/lib/db/connection';
import { media, mediaIdentifiers } from '@/lib/db/schema';

export async function redirectLegacyTitle(kind: 'movie' | 'series', id: string): Promise<never> {
  const db = getDatabase();
  if (!db) notFound();
  let canonicalId: string | undefined;
  if (/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(id)) {
    const [title] = await db.select({ id: media.id }).from(media)
      .where(and(eq(media.id, id), eq(media.kind, kind))).limit(1);
    canonicalId = title?.id;
  } else if (/^\d{1,12}$/.test(id)) {
    const [title] = await db.select({ id: media.id }).from(mediaIdentifiers)
      .innerJoin(media, eq(media.id, mediaIdentifiers.mediaId))
      .where(and(eq(mediaIdentifiers.provider, 'tmdb'), eq(mediaIdentifiers.externalId, id), eq(media.kind, kind)))
      .limit(1);
    canonicalId = title?.id;
  }
  if (!canonicalId) notFound();
  permanentRedirect(`/catalog/${canonicalId}`);
}
