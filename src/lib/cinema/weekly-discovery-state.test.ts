import { describe, expect, it } from 'vitest';
import { isoWeekKey, readWeeklyDiscoverySnapshot, weeklyDiscoverySnapshot, type WeeklyDiscoveryEntry } from './weekly-discovery-state';

const entry: WeeklyDiscoveryEntry = {
  id: 'media-1', description: 'Because you rated a related title highly', reason: 'Shared story and genre evidence.',
  score: 0.8, rerank_score: 0.76, redundancy: 0.2, retrieval_sources: ['semantic', 'structured'],
};

describe('weekly discovery snapshot state', () => {
  it('uses ISO weeks across a calendar-year boundary', () => {
    expect(isoWeekKey(new Date('2027-01-01T12:00:00Z'))).toBe('2026-W53');
    expect(isoWeekKey(new Date('2027-01-04T00:00:00Z'))).toBe('2027-W01');
  });

  it('limits stored items and only reads the matching current week', () => {
    const snapshot = weeklyDiscoverySnapshot('2026-W53', new Date('2027-01-01T12:00:00Z'), Array(24).fill(entry));
    expect(snapshot.items).toHaveLength(20);
    expect(readWeeklyDiscoverySnapshot(snapshot, '2026-W53')?.items[0]).toEqual(entry);
    expect(readWeeklyDiscoverySnapshot(snapshot, '2027-W01')).toBeNull();
    expect(readWeeklyDiscoverySnapshot({ ...snapshot, items: [{ ...entry, score: Number.NaN }] }, '2026-W53')).toBeNull();
  });
});
