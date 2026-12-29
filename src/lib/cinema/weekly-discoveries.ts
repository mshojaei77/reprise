import 'server-only';
import { and, eq } from 'drizzle-orm';
import { getDatabase } from '@/lib/db/connection';
import { recommendationSnapshots } from '@/lib/db/schema';
import { profileRevision } from './profile-snapshot';
import { personalMatches } from './discovery';
import { titlesById, type Title } from './catalog';
import { isoWeekKey, readWeeklyDiscoverySnapshot, weeklyDiscoverySnapshot, type WeeklyDiscoveryEntry } from './weekly-discovery-state';

const kind = 'weekly-discoveries';
const modelRevision = 'watchify-weekly-discoveries-v1';
const pending = new Map<string, Promise<WeeklyDiscovery[]>>();

export type WeeklyDiscovery = WeeklyDiscoveryEntry & { title: Title };

async function hydrate(entries: readonly WeeklyDiscoveryEntry[]): Promise<WeeklyDiscovery[]> {
  const titles = await titlesById(entries.map(item => item.id));
  return entries.flatMap(item => {
    const title = titles.get(item.id);
    return title ? [{ ...item, title }] : [];
  });
}

async function load(profile: string, weekKey: string, force: boolean): Promise<WeeklyDiscovery[]> {
  const db = getDatabase();
  if (!db) return [];
  if (!force) {
    const [existing] = await db.select({ payload: recommendationSnapshots.payload }).from(recommendationSnapshots)
      .where(and(eq(recommendationSnapshots.profileId, profile), eq(recommendationSnapshots.kind, kind))).limit(1);
    const snapshot = readWeeklyDiscoverySnapshot(existing?.payload, weekKey);
    if (snapshot) return hydrate(snapshot.items);
  }

  const matches = await personalMatches(profile, 120);
  if (!matches.length) return [];
  const entries: WeeklyDiscoveryEntry[] = matches.slice(0, 20).map(match => ({
    id: match.id,
    description: match.short_reason,
    reason: match.explanation,
    score: match.score,
    rerank_score: match.rerank_score,
    redundancy: match.redundancy,
    retrieval_sources: match.retrieval_sources,
  }));
  const updatedAt = new Date();
  const snapshot = weeklyDiscoverySnapshot(weekKey, updatedAt, entries);
  const revision = await profileRevision(profile);
  await db.insert(recommendationSnapshots).values({
    profileId: profile, kind, modelRevision, profileRevision: revision, payload: snapshot, updatedAt,
  }).onConflictDoUpdate({
    target: [recommendationSnapshots.profileId, recommendationSnapshots.kind],
    set: { modelRevision, profileRevision: revision, payload: snapshot, updatedAt },
  });
  return hydrate(snapshot.items);
}

export function weeklyDiscoveries(profile: string, force = false): Promise<WeeklyDiscovery[]> {
  const weekKey = isoWeekKey(new Date());
  const key = `${profile}:${weekKey}:${force ? 'refresh' : 'read'}`;
  const existing = pending.get(key);
  if (existing) return existing;
  const task = load(profile, weekKey, force);
  pending.set(key, task);
  void task.finally(() => { if (pending.get(key) === task) pending.delete(key); }).catch(() => {});
  return task;
}
