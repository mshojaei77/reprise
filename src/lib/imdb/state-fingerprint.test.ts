import { describe, expect, it } from 'vitest';
import { ratingImportStateFingerprint } from './state-fingerprint';

const previousSource = [
  { titleId: 'title-2', externalTitleId: 'tt0000002', rating: 7, sourceHash: 'b'.repeat(64) },
  { titleId: 'title-1', externalTitleId: 'tt0000001', rating: 9, sourceHash: 'a'.repeat(64) },
];
const current = [
  { titleId: 'title-2', rating: 6, source: 'watchify', ratingRevision: 3, viewingStatus: 'finished' },
  { titleId: 'title-1', rating: 9, source: 'imdb-import', ratingRevision: 1, viewingStatus: null },
];

describe('IMDb import state fingerprint', () => {
  it('is stable when equivalent source and current rows arrive in another order', () => {
    expect(ratingImportStateFingerprint({ previousSource, current })).toBe(
      ratingImportStateFingerprint({ previousSource: [...previousSource].reverse(), current: [...current].reverse() }),
    );
  });

  it('changes when a rating, revision, viewing state, or source baseline changes', () => {
    const baseline = ratingImportStateFingerprint({ previousSource, current });
    expect(ratingImportStateFingerprint({ previousSource, current: current.map(row =>
      row.titleId === 'title-1' ? { ...row, rating: 8 } : row) })).not.toBe(baseline);
    expect(ratingImportStateFingerprint({ previousSource, current: current.map(row =>
      row.titleId === 'title-1' ? { ...row, ratingRevision: 2 } : row) })).not.toBe(baseline);
    expect(ratingImportStateFingerprint({ previousSource, current: current.map(row =>
      row.titleId === 'title-1' ? { ...row, viewingStatus: 'finished' } : row) })).not.toBe(baseline);
    expect(ratingImportStateFingerprint({ previousSource: previousSource.map(row =>
      row.titleId === 'title-1' ? { ...row, sourceHash: 'c'.repeat(64) } : row), current })).not.toBe(baseline);
  });
});
