export type WeeklyDiscoveryEntry = {
  id: string;
  description: string;
  reason: string;
  score: number;
  rerank_score: number;
  redundancy: number;
  retrieval_sources: string[];
};

export type WeeklyDiscoverySnapshot = {
  version: 1;
  weekKey: string;
  updatedAt: string;
  items: WeeklyDiscoveryEntry[];
};

export function isoWeekKey(date: Date): string {
  if (Number.isNaN(date.getTime())) throw new RangeError('A valid date is required.');
  const thursday = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  const day = thursday.getUTCDay() || 7;
  thursday.setUTCDate(thursday.getUTCDate() + 4 - day);
  const yearStart = new Date(Date.UTC(thursday.getUTCFullYear(), 0, 1));
  const week = Math.ceil(((thursday.getTime() - yearStart.getTime()) / 86_400_000 + 1) / 7);
  return `${thursday.getUTCFullYear()}-W${String(week).padStart(2, '0')}`;
}

export function weeklyDiscoverySnapshot(
  weekKey: string,
  updatedAt: Date,
  entries: readonly WeeklyDiscoveryEntry[],
): WeeklyDiscoverySnapshot {
  if (!/^\d{4}-W\d{2}$/.test(weekKey) || Number.isNaN(updatedAt.getTime())) {
    throw new RangeError('Weekly snapshot identity is invalid.');
  }
  return { version: 1, weekKey, updatedAt: updatedAt.toISOString(), items: entries.slice(0, 20).map(item => ({
    id: item.id,
    description: item.description.slice(0, 500),
    reason: item.reason.slice(0, 1000),
    score: item.score,
    rerank_score: item.rerank_score,
    redundancy: item.redundancy,
    retrieval_sources: item.retrieval_sources.slice(0, 12),
  })) };
}

export function readWeeklyDiscoverySnapshot(value: unknown, weekKey: string): WeeklyDiscoverySnapshot | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const snapshot = value as Partial<WeeklyDiscoverySnapshot>;
  if (snapshot.version !== 1 || snapshot.weekKey !== weekKey || typeof snapshot.updatedAt !== 'string' ||
      !Array.isArray(snapshot.items) || snapshot.items.length > 20 || Number.isNaN(Date.parse(snapshot.updatedAt))) return null;
  const valid = snapshot.items.every(item => !!item && typeof item === 'object' && typeof item.id === 'string' &&
    item.id.length > 0 && typeof item.description === 'string' && typeof item.reason === 'string' &&
    Number.isFinite(item.score) && Number.isFinite(item.rerank_score) && Number.isFinite(item.redundancy) &&
    Array.isArray(item.retrieval_sources) && item.retrieval_sources.every(source => typeof source === 'string'));
  return valid ? snapshot as WeeklyDiscoverySnapshot : null;
}
