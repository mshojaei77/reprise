import 'server-only';

import { library } from './personal';
import type { Params } from './catalog';
import { scoreTasteCandidate } from './taste-model';
import { tasteSnapshot } from './profile-snapshot';

type SmartFilters = Pick<Params, 'kind' | 'q' | 'genre' | 'collection' | 'added' | 'rating'>;
type SmartOrderResult = Awaited<ReturnType<typeof loadSmartWatchlist>>;
const cache = new Map<string, { expiresAt: number; value: Promise<SmartOrderResult> }>();
const cacheTtlMs = 30_000;

async function loadSmartWatchlist(profile: string, filters: SmartFilters) {
  const [results, snapshot] = await Promise.all([
    library(profile, 'watchlist', { ...filters, sort: 'smart' }),
    tasteSnapshot(profile),
  ]);
  const rows = [...results.rows].sort((a, b) => {
    const left = scoreTasteCandidate(snapshot.taste, { ...a.title, mediaId: a.title.id }, snapshot.preferences).score;
    const right = scoreTasteCandidate(snapshot.taste, { ...b.title, mediaId: b.title.id }, snapshot.preferences).score;
    return right - left || a.title.title.localeCompare(b.title.title);
  });
  return { rows, counts: results.counts };
}

export function clearSmartWatchlistOrderCache(profile: string) {
  for (const key of cache.keys()) if (key.startsWith(`${profile}:`)) cache.delete(key);
}

export function smartWatchlist(profile: string, params: Params) {
  const filters: SmartFilters = {
    kind: params.kind, q: params.q, genre: params.genre, collection: params.collection,
    added: params.added, rating: params.rating,
  };
  const key = `${profile}:${JSON.stringify(filters)}`;
  const previous = cache.get(key);
  if (previous && previous.expiresAt > Date.now()) {
    cache.delete(key);
    cache.set(key, previous);
    return previous.value;
  }
  const entry = { expiresAt: Date.now() + cacheTtlMs, value: loadSmartWatchlist(profile, filters) };
  cache.set(key, entry);
  if (cache.size > 24) cache.delete(cache.keys().next().value!);
  void entry.value.catch(() => { if (cache.get(key) === entry) cache.delete(key); });
  return entry.value;
}
