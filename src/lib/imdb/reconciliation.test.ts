import { describe, expect, it } from 'vitest';
import {
  classifyRatingSync, planRatingReconciliation, ratingNeedsMutation,
  ratingSyncDesiredAction, snapshotRetryDecision, validateRatingImportRequest, hasRatingSyncDifference,
  snapshotIdentityMatches,
} from './reconciliation';

const source = (titleId: string, rating: number) => ({ titleId, rating, externalTitleId: `tt-${titleId}` });
const current = (titleId: string, rating: number | null, sourceName: string | null = 'imdb-import') => ({
  titleId, rating, source: sourceName,
});
const incoming = (titleId: string, rating: number) => ({ titleId, rating, externalTitleId: `tt-${titleId}` });

describe('authoritative rating reconciliation', () => {
  it('adds an imported rating as one current observation', () => {
    const result = planRatingReconciliation({
      mode: 'partial', previousSource: [], current: [], incoming: [incoming('a', 8)],
    });
    expect(result.summary.additions).toBe(1);
    expect(result.rows[0]).toMatchObject({ operation: 'add', incomingRating: 8 });
  });

  it('replaces a changed source rating and overwrites a conflicting local edit', () => {
    const result = planRatingReconciliation({
      mode: 'partial',
      previousSource: [source('a', 8)],
      current: [current('a', 10, 'watchify')],
      incoming: [incoming('a', 7)],
    });
    expect(result.rows[0]).toMatchObject({
      operation: 'update', previousSourceRating: 8, currentRating: 10,
      incomingRating: 7, localEditOverwritten: true,
    });
    expect(result.summary.localEditsOverwritten).toBe(1);
  });

  it('does not count the previous imported value as a local edit when the source changes', () => {
    const result = planRatingReconciliation({
      mode: 'partial',
      previousSource: [source('a', 8)],
      current: [current('a', 8, 'imdb-import')],
      incoming: [incoming('a', 7)],
    });
    expect(result.rows[0]).toMatchObject({ operation: 'update', localEditOverwritten: false });
  });

  it('removes previously imported ratings only in a complete snapshot', () => {
    const complete = planRatingReconciliation({
      mode: 'complete', previousSource: [source('a', 8)], current: [current('a', 9, 'watchify')], incoming: [],
    });
    const partial = planRatingReconciliation({
      mode: 'partial', previousSource: [source('a', 8)], current: [current('a', 9, 'watchify')], incoming: [],
    });
    expect(complete.rows).toMatchObject([{ operation: 'remove', currentRating: 9, incomingRating: null }]);
    expect(complete.summary.removals).toBe(1);
    expect(partial.rows).toEqual([]);
  });

  it('does not infer deletions from a complete snapshot with unresolved identities', () => {
    const result = planRatingReconciliation({
      mode: 'complete',
      identityComplete: false,
      previousSource: [source('a', 8)],
      current: [current('a', 8)],
      incoming: [],
    });
    expect(result.rows).toEqual([]);
    expect(result.summary.removals).toBe(0);
  });

  it('does not delete a rating owned by another provider when one source omits it', () => {
    const result = planRatingReconciliation({
      mode: 'complete',
      scopeSource: 'imdb-import:default',
      previousSource: [source('a', 8)],
      current: [current('a', 9, 'trakt-import:default')],
      incoming: [],
    });
    expect(result.rows).toMatchObject([{ operation: 'preserve-out-of-scope', currentRating: 9 }]);
    expect(result.summary.outOfScopePreserved).toBe(1);
    expect(result.summary.removals).toBe(0);
  });

  it('preserves local-only ratings by default and removes them only for explicit exact mirror', () => {
    const input = {
      mode: 'complete' as const, previousSource: [], current: [current('local', 9, 'watchify')], incoming: [],
    };
    const preserved = planRatingReconciliation(input);
    const mirrored = planRatingReconciliation({ ...input, exactMirrorLocalOnly: true });
    expect(preserved.rows).toMatchObject([{ operation: 'preserve-local', localOnlyPreserved: true }]);
    expect(preserved.summary.localOnlyPreserved).toBe(1);
    expect(mirrored.rows).toMatchObject([{ operation: 'remove', localEditOverwritten: true }]);
  });

  it('restores a source rating removed from the current baseline when it returns', () => {
    const result = planRatingReconciliation({
      mode: 'complete', previousSource: [], current: [current('a', null)],
      incoming: [incoming('a', 8)], previouslySeen: new Set(['a']),
    });
    expect(result.rows[0]).toMatchObject({ operation: 'restore', currentRating: null, incomingRating: 8 });
    expect(result.summary.restorations).toBe(1);
  });

  it('does not create a rating mutation when the current value already matches', () => {
    const result = planRatingReconciliation({
      mode: 'complete',
      previousSource: [source('a', 8)],
      current: [current('a', 8)],
      incoming: [incoming('a', 8)],
    });
    expect(result.rows[0].operation).toBe('unchanged');
    expect(ratingNeedsMutation(8, 8)).toBe(false);
  });

  it('only treats a net difference from a known baseline as acknowledgeable', () => {
    expect(hasRatingSyncDifference(false, null, 8)).toBe(false);
    expect(hasRatingSyncDifference(true, 8, 8)).toBe(false);
    expect(hasRatingSyncDifference(true, null, 8)).toBe(true);
    expect(hasRatingSyncDifference(true, 8, null)).toBe(true);
  });

  it('rejects invalid or duplicate canonical identities instead of silently collapsing them', () => {
    expect(() => planRatingReconciliation({
      mode: 'partial',
      previousSource: [],
      current: [],
      incoming: [incoming('a', 11)],
    })).toThrow(/invalid personal rating/);
    expect(() => planRatingReconciliation({
      mode: 'partial',
      previousSource: [],
      current: [],
      incoming: [incoming('a', 8), incoming('a', 9)],
    })).toThrow(/duplicate canonical title ID/);
  });

  it('treats a deliberate reimport as a new operation even when its checksum is unchanged', () => {
    expect(snapshotRetryDecision(null, { fileChecksum: 'abc', importMode: 'complete' })).toBe('new-operation');
    expect(snapshotRetryDecision({
      fileChecksum: 'abc', importMode: 'complete', reconciliationStatus: 'applied',
    }, { fileChecksum: 'abc', importMode: 'complete' })).toBe('already-applied');
    expect(() => snapshotRetryDecision({
      fileChecksum: 'abc', importMode: 'partial', reconciliationStatus: 'applied',
    }, { fileChecksum: 'abc', importMode: 'complete' })).toThrow(/different file, mode, or mirror option/);
  });

  it('binds apply to the exact canonical identity resolution saved at preview', () => {
    const preview = [
      { externalTitleId: 'tt0000001', canonicalTitleId: 'media-a', identityStatus: 'matched' as const },
      { externalTitleId: 'tt0000002', canonicalTitleId: null, identityStatus: 'new' as const },
    ];
    expect(snapshotIdentityMatches(preview, preview)).toBe(true);
    expect(snapshotIdentityMatches(preview, [
      { ...preview[0], canonicalTitleId: 'media-b' },
      preview[1],
    ])).toBe(false);
    expect(snapshotIdentityMatches(preview, [
      preview[0],
      { ...preview[1], identityStatus: 'matched' },
    ])).toBe(false);
    expect(snapshotIdentityMatches(preview, [
      preview[0],
      { ...preview[1], identityStatus: null },
    ])).toBe(false);
  });

  it('requires an operation-bound confirmation before any complete snapshot can apply', () => {
    const request = {
      action: 'apply' as const, importMode: 'complete' as const,
      operationId: 'snapshot-op', confirmComplete: true,
    };
    expect(() => validateRatingImportRequest({ ...request, confirmComplete: false }))
      .toThrow(/confirm-complete/);
    expect(() => validateRatingImportRequest({ ...request, operationId: null }))
      .toThrow(/operation ID/);
    expect(() => validateRatingImportRequest({
      ...request, exactMirrorLocalOnly: true, confirmExactMirror: false,
    })).toThrow(/confirm-exact-mirror/);
    expect(() => validateRatingImportRequest({
      ...request, exactMirrorLocalOnly: true, confirmExactMirror: true,
    })).not.toThrow();
  });

  it('allows partial snapshots without deletion confirmation and rejects mirror mode on partial input', () => {
    expect(() => validateRatingImportRequest({
      action: 'apply', importMode: 'partial', operationId: 'snapshot-op',
    })).not.toThrow();
    expect(() => validateRatingImportRequest({
      action: 'preview', importMode: 'partial', exactMirrorLocalOnly: true,
    })).toThrow(/requires --mode complete/);
  });
});

describe('IMDb synchronization classification', () => {
  it('collapses arbitrarily many edits to one net difference', () => {
    expect(classifyRatingSync({
      baselineKnown: true, baselineRating: 8, currentRating: 7, currentRevision: 4, imdbTitleId: 'tt1234567',
    })).toBe('changed-locally');
  });

  it('clears a pending difference when the current rating returns to the imported value', () => {
    expect(classifyRatingSync({
      baselineKnown: true, baselineRating: 8, currentRating: 8, currentRevision: 5, imdbTitleId: 'tt1234567',
    })).toBe('synced');
  });

  it('shows local additions, changes, and removals separately', () => {
    const classify = (baselineRating: number | null, currentRating: number | null) => classifyRatingSync({
      baselineKnown: true, baselineRating, currentRating, currentRevision: 1, imdbTitleId: 'tt1234567',
    });
    expect(classify(null, 9)).toBe('added-locally');
    expect(classify(8, 10)).toBe('changed-locally');
    expect(classify(8, null)).toBe('removed-locally');
  });

  it('distinguishes unknown baseline and unresolved identity from verified absence', () => {
    expect(classifyRatingSync({
      baselineKnown: false, baselineRating: null, currentRating: 9, currentRevision: 1, imdbTitleId: 'tt1234567',
    })).toBe('baseline-unknown');
    expect(classifyRatingSync({
      baselineKnown: true, baselineRating: null, currentRating: 9, currentRevision: 1, imdbTitleId: null,
    })).toBe('identity-unresolved');
  });

  it('marks an acknowledgement awaiting, verified, or stale by rating revision', () => {
    const acknowledgement = {
      desiredRating: 10 as number | null, acknowledgedRevision: 4,
      verificationStatus: 'awaiting_verification' as const,
    };
    const input = {
      baselineKnown: true, baselineRating: 8, currentRating: 10 as number | null,
      currentRevision: 4, imdbTitleId: 'tt1234567', acknowledgement,
    };
    expect(classifyRatingSync(input)).toBe('awaiting-verification');
    expect(classifyRatingSync({
      ...input, acknowledgement: { ...acknowledgement, verificationStatus: 'verified' },
    })).toBe('verified');
    expect(classifyRatingSync({ ...input, currentRevision: 5 })).toBe('changed-locally');
    expect(classifyRatingSync({
      ...input, acknowledgement: { ...acknowledgement, verificationStatus: 'discrepancy' },
    })).toBe('discrepancy');
  });

  it('exports the correct manual action including removal', () => {
    expect(ratingSyncDesiredAction(8, 8)).toBe('UPDATE_RATING');
    expect(ratingSyncDesiredAction(null, 9)).toBe('ADD_RATING');
    expect(ratingSyncDesiredAction(8, null)).toBe('REMOVE_RATING');
  });
});
