import 'server-only';
import { and, asc, desc, eq, ilike, inArray } from 'drizzle-orm';
import { getDatabase } from '@/lib/db/connection';
import { collectionItems, collections, generatedCollectionExclusions, media, profiles } from '@/lib/db/schema';
import { personalMatches } from './discovery';
import { titlesById } from './catalog';
import { matchesSmartWatchlistSpec, smartWatchlistSeedHint } from './smart-watchlist-parser';
import { tasteSnapshot } from './profile-snapshot';

const pending = new Set<string>();
let refreshWorkerStarted = false;

export async function resolveSmartWatchlistSeed(prompt: string) {
  const hint = smartWatchlistSeedHint(prompt);
  if (!hint) return null;
  const db = getDatabase();
  if (!db) return null;
  const pattern = `%${hint.replace(/[\\%_]/g, '\\$&')}%`;
  const rows = await db.select({ id: media.id, title: media.title }).from(media)
    .where(ilike(media.title, pattern)).orderBy(asc(media.title), media.id).limit(10);
  return rows.find(row => row.title.toLocaleLowerCase('en-US') === hint.toLocaleLowerCase('en-US'))?.id ?? rows[0]?.id ?? null;
}

export async function refreshSmartWatchlist(profile: string, collectionId: string, force = false) {
  const db = getDatabase();
  if (!db) return 0;
  const [collection] = await db.select().from(collections).where(and(
    eq(collections.id, collectionId), eq(collections.profileId, profile), inArray(collections.collectionType, ['smart', 'mix']),
  ));
  const spec = collection?.smartSpec;
  if (!collection || !spec || (collection.frozen && !force) || (collection.archived && !force)) return 0;

  const matches = await personalMatches(profile, 120);
  const titles = await titlesById([...matches.map(match => match.id), ...(spec.seedMediaId ? [spec.seedMediaId] : [])]);
  const seed = spec.seedMediaId ? titles.get(spec.seedMediaId) : null;
  const excludedRows = await db.select({ mediaId: generatedCollectionExclusions.mediaId }).from(generatedCollectionExclusions)
    .where(eq(generatedCollectionExclusions.collectionId, collectionId));
  const excluded = new Set(excludedRows.map(item => item.mediaId));
  const ids = matches.flatMap(match => {
    if (match.id === spec.seedMediaId || excluded.has(match.id)) return [];
    const title = titles.get(match.id);
    return title && matchesSmartWatchlistSpec(title, spec, seed) ? [match.id] : [];
  }).slice(0, 20);

  await db.transaction(async tx => {
    const [locked] = await tx.select({ id: collections.id, frozen: collections.frozen, archived: collections.archived }).from(collections)
      .where(and(eq(collections.id, collectionId), eq(collections.profileId, profile), inArray(collections.collectionType, ['smart', 'mix'])))
      .for('update');
    if (!locked || (locked.frozen && !force) || (locked.archived && !force)) return;
    await tx.delete(collectionItems).where(eq(collectionItems.collectionId, collectionId));
    if (ids.length) await tx.insert(collectionItems).values(ids.map((mediaId, index) => ({
      collectionId, mediaId, position: index + 1,
    }))).onConflictDoNothing();
    await tx.update(collections).set({ lastRefreshedAt: new Date() }).where(eq(collections.id, collectionId));
  });
  return ids.length;
}

function refreshDue(policy: 'manual' | 'daily' | 'weekly', frozen: boolean, lastRefreshedAt: Date | null) {
  if (frozen || policy === 'manual') return false;
  const interval = policy === 'daily' ? 24 * 60 * 60 * 1000 : 7 * 24 * 60 * 60 * 1000;
  return !lastRefreshedAt || Date.now() - lastRefreshedAt.getTime() >= interval;
}

export function scheduleSmartWatchlistRefresh(profile: string, collectionId: string) {
  const key = `${profile}:${collectionId}`;
  if (pending.has(key)) return;
  pending.add(key);
  const timer = setTimeout(() => {
    void refreshSmartWatchlist(profile, collectionId).catch(() => {
      console.error('[smart-watchlist] background refresh failed');
    }).finally(() => pending.delete(key));
  }, 0);
  timer.unref?.();
}

export function startSmartWatchlistRefreshWorker() {
  if (refreshWorkerStarted) return;
  refreshWorkerStarted = true;
  const checkDue = async () => {
    const db = getDatabase();
    if (!db) return;
    const lists = await db.select({
      id: collections.id, profileId: collections.profileId, refreshPolicy: collections.refreshPolicy,
      frozen: collections.frozen, archived: collections.archived, lastRefreshedAt: collections.lastRefreshedAt,
    }).from(collections).where(inArray(collections.collectionType, ['smart', 'mix']));
    for (const list of lists) {
      if (!list.archived && refreshDue(list.refreshPolicy, list.frozen, list.lastRefreshedAt)) {
        scheduleSmartWatchlistRefresh(list.profileId, list.id);
      }
    }
  };
  void checkDue().catch(() => console.error('[smart-watchlist] due scan failed'));
  const timer = setInterval(() => {
    void checkDue().catch(() => console.error('[smart-watchlist] due scan failed'));
  }, 60 * 60 * 1000);
  timer.unref?.();
}

export async function smartWatchlistsForProfile(profile: string, includeArchived = false) {
  const db = getDatabase();
  if (!db) return [];
  const lists = await db.select().from(collections).where(and(
    eq(collections.profileId, profile), eq(collections.collectionType, 'smart'),
    includeArchived ? undefined : eq(collections.archived, false),
  )).orderBy(asc(collections.name), collections.id);
  if (!lists.length) return [];
  for (const list of lists) {
    if (!list.archived && refreshDue(list.refreshPolicy, list.frozen, list.lastRefreshedAt)) scheduleSmartWatchlistRefresh(profile, list.id);
  }
  const items = await db.select({ collectionId: collectionItems.collectionId, mediaId: collectionItems.mediaId, position: collectionItems.position })
    .from(collectionItems).where(inArray(collectionItems.collectionId, lists.map(list => list.id)))
    .orderBy(asc(collectionItems.collectionId), asc(collectionItems.position), asc(collectionItems.mediaId));
  const titles = await titlesById(items.map(item => item.mediaId));
  const byCollection = new Map<string, Array<{ title: NonNullable<ReturnType<typeof titles.get>>; position: number }>>();
  for (const item of items) {
    const title = titles.get(item.mediaId);
    if (!title) continue;
    const group = byCollection.get(item.collectionId) ?? [];
    group.push({ title, position: item.position });
    byCollection.set(item.collectionId, group);
  }
  return lists.map(list => ({ ...list, items: byCollection.get(list.id) ?? [] }));
}

export async function smartWatchlistForProfile(profile: string, collectionId: string) {
  const db = getDatabase();
  if (!db) return null;
  const [list] = await db.select().from(collections).where(and(
    eq(collections.id, collectionId), eq(collections.profileId, profile), inArray(collections.collectionType, ['smart', 'mix']),
  ));
  if (!list) return null;
  if (!list.archived && refreshDue(list.refreshPolicy, list.frozen, list.lastRefreshedAt)) scheduleSmartWatchlistRefresh(profile, list.id);
  const items = await db.select({ mediaId: collectionItems.mediaId, position: collectionItems.position })
    .from(collectionItems).where(eq(collectionItems.collectionId, list.id))
    .orderBy(asc(collectionItems.position), asc(collectionItems.mediaId));
  const titles = await titlesById(items.map(item => item.mediaId));
  return { ...list, items: items.flatMap(item => {
    const title = titles.get(item.mediaId);
    return title ? [{ title, position: item.position }] : [];
  }) };
}

export async function personalizedMixesForProfile(profile: string, includeArchived = false) {
  const db = getDatabase();
  if (!db) return [];
  const { storyInterests } = await tasteSnapshot(profile);
  const interests = storyInterests.filter(item => item.independentSupport >= 2).slice(0, 5);
  const newIds = await db.transaction(async tx => {
    const [owned] = await tx.select({ id: profiles.id }).from(profiles).where(eq(profiles.id, profile)).for('update');
    if (!owned) return [];
    const existing = await tx.select({ id: collections.id, spec: collections.smartSpec }).from(collections).where(and(
      eq(collections.profileId, profile), eq(collections.collectionType, 'mix'),
    ));
    const storyIds = new Set(existing.flatMap(row => row.spec?.mode === 'story-mix' ? row.spec.storyIds : []));
    const created: string[] = [];
    for (const interest of interests) {
      if (storyIds.has(interest.canonicalThemeId)) continue;
      const [row] = await tx.insert(collections).values({
        profileId: profile,
        name: `${interest.displayLabel} Mix`,
        collectionType: 'mix',
        smartPrompt: `A persistent mix for your recurring interest in ${interest.displayLabel}.`,
        smartSpec: {
          version: 1, mode: 'story-mix', kind: '', genres: [], moods: [], themes: [],
          storyIds: [interest.canonicalThemeId], minutes: null, beforeYear: null, afterYear: null,
          seedMediaId: null, coverMediaId: interest.representativeMediaId, unseen: true,
        },
        refreshPolicy: 'weekly', frozen: false, pinned: false, archived: false,
      }).returning({ id: collections.id });
      created.push(row.id);
      storyIds.add(interest.canonicalThemeId);
    }
    return created;
  });
  for (const id of newIds) scheduleSmartWatchlistRefresh(profile, id);
  const lists = await db.select().from(collections).where(and(
    eq(collections.profileId, profile), eq(collections.collectionType, 'mix'),
    includeArchived ? undefined : eq(collections.archived, false),
  )).orderBy(desc(collections.pinned), asc(collections.name), collections.id);
  for (const list of lists) {
    if (!list.archived && refreshDue(list.refreshPolicy, list.frozen, list.lastRefreshedAt)) scheduleSmartWatchlistRefresh(profile, list.id);
  }
  if (!lists.length) return [];
  const items = await db.select({ collectionId: collectionItems.collectionId, mediaId: collectionItems.mediaId, position: collectionItems.position })
    .from(collectionItems).where(inArray(collectionItems.collectionId, lists.map(list => list.id)))
    .orderBy(asc(collectionItems.collectionId), asc(collectionItems.position), asc(collectionItems.mediaId));
  const covers = lists.flatMap(list => list.smartSpec?.coverMediaId ? [list.smartSpec.coverMediaId] : []);
  const titles = await titlesById([...items.map(item => item.mediaId), ...covers]);
  const byCollection = new Map<string, Array<{ title: NonNullable<ReturnType<typeof titles.get>>; position: number }>>();
  for (const item of items) {
    const title = titles.get(item.mediaId);
    if (!title) continue;
    const group = byCollection.get(item.collectionId) ?? [];
    group.push({ title, position: item.position });
    byCollection.set(item.collectionId, group);
  }
  return lists.map(list => ({
    ...list,
    coverTitle: list.smartSpec?.coverMediaId ? titles.get(list.smartSpec.coverMediaId) ?? null : null,
    items: byCollection.get(list.id) ?? [],
  }));
}
