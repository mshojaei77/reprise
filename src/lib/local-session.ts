import 'server-only';

import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { cache } from 'react';
import { and, eq, gt, lte } from 'drizzle-orm';
import { cookies } from 'next/headers';
import { getDatabase } from './db/connection';
import { localAccounts, localSessions } from './db/schema';

const hashPassword = promisify(scrypt);
const COOKIE = 'reprise_session';
const TOKEN = /^[A-Za-z0-9_-]{43}$/;
const SESSION_SECONDS = 7 * 24 * 60 * 60;
const digest = (token: string) => createHash('sha256').update(token).digest('hex');

export async function signIn(username: string, password: string) {
  const db = getDatabase();
  if (!db || !/^[a-z0-9][a-z0-9_-]{1,39}$/.test(username) || !/^[A-Za-z0-9_-]{32}$/.test(password)) return false;
  const [account] = await db.select().from(localAccounts).where(eq(localAccounts.username, username));
  const [salt, expected] = (account?.passwordHash ?? `${'0'.repeat(32)}:${'0'.repeat(128)}`).split(':');
  const actual = await hashPassword(password, salt, 64) as Buffer;
  if (!timingSafeEqual(actual, Buffer.from(expected, 'hex')) || !account) return false;

  await signOut();
  const token = randomBytes(32).toString('base64url');
  const now = new Date();
  await db.transaction(async (tx) => {
    await tx.delete(localSessions).where(and(
      eq(localSessions.profileId, account.profileId), lte(localSessions.expiresAt, now),
    ));
    await tx.insert(localSessions).values({
      tokenHash: digest(token), profileId: account.profileId,
      expiresAt: new Date(now.getTime() + SESSION_SECONDS * 1000),
    });
  });
  (await cookies()).set(COOKIE, token, {
    httpOnly: true, sameSite: 'lax', secure: process.env.REPRISE_SECURE_COOKIES === 'true',
    path: '/', maxAge: SESSION_SECONDS,
  });
  return true;
}

export const activeProfile = cache(async function activeProfile() {
  const token = (await cookies()).get(COOKIE)?.value;
  const db = getDatabase();
  if (!token || !TOKEN.test(token) || !db) return undefined;
  const [session] = await db.select({ profileId: localSessions.profileId }).from(localSessions).where(and(
    eq(localSessions.tokenHash, digest(token)), gt(localSessions.expiresAt, new Date()),
  ));
  return session?.profileId;
});

export async function signOut() {
  const jar = await cookies();
  const token = jar.get(COOKIE)?.value;
  if (token && TOKEN.test(token)) {
    await getDatabase()?.delete(localSessions).where(eq(localSessions.tokenHash, digest(token)));
  }
  jar.delete(COOKIE);
}
