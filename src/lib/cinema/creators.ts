import 'server-only';
import { asc, eq } from 'drizzle-orm';
import { getDatabase } from '@/lib/db/connection';
import { creatorFollows } from '@/lib/db/schema';

export type CreatorRole = 'actor' | 'director' | 'writer' | 'studio';

export function creatorNameKey(name: string) {
  return name.trim().replace(/\s+/g, ' ').toLocaleLowerCase('en-US');
}

export function creatorIsFollowed(
  follows: readonly { role: CreatorRole; nameKey: string }[], role: CreatorRole, name: string,
) {
  const key = creatorNameKey(name);
  return follows.some(item => item.role === role && item.nameKey === key);
}

export async function followedCreators(profile: string) {
  const db = getDatabase();
  return db ? db.select().from(creatorFollows).where(eq(creatorFollows.profileId, profile))
    .orderBy(asc(creatorFollows.role), asc(creatorFollows.nameKey)) : [];
}
