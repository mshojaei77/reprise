import { isValidPersonalRating } from '../cinema/rating-rules.ts';

export type RatingValue = number | null;
export type ImportMode = 'complete' | 'partial';
export type RatingImportAction = 'preview' | 'apply';
export type ReconciliationOperation =
  | 'add' | 'update' | 'remove' | 'restore' | 'unchanged'
  | 'preserve-local' | 'preserve-out-of-scope';

export type ImportedRating = {
  titleId: string;
  rating: number;
  externalTitleId: string;
};

export type SourceRating = {
  titleId: string;
  rating: number;
  externalTitleId: string;
};

export type SnapshotIdentity = {
  externalTitleId: string;
  canonicalTitleId: string | null;
  identityStatus: 'matched' | 'new' | 'conflict' | null;
};

export function snapshotIdentityMatches(
  preview: readonly SnapshotIdentity[],
  resolved: readonly SnapshotIdentity[],
) {
  if (preview.length !== resolved.length) return false;
  const sortByExternalId = (rows: readonly SnapshotIdentity[]) => [...rows]
    .sort((a, b) => a.externalTitleId.localeCompare(b.externalTitleId));
  const prior = sortByExternalId(preview);
  const next = sortByExternalId(resolved);
  return prior.every((row, index) =>
    row.externalTitleId === next[index].externalTitleId &&
    row.canonicalTitleId === next[index].canonicalTitleId &&
    row.identityStatus !== null &&
    row.identityStatus === next[index].identityStatus);
}

export type CurrentRating = {
  titleId: string;
  rating: RatingValue;
  source: string | null;
};

export type RatingReconciliation = {
  titleId: string;
  operation: ReconciliationOperation;
  previousSourceRating: RatingValue;
  currentRating: RatingValue;
  incomingRating: RatingValue;
  localEditOverwritten: boolean;
  localOnlyPreserved: boolean;
};

export type RatingReconciliationSummary = {
  additions: number;
  updates: number;
  removals: number;
  restorations: number;
  unchanged: number;
  localEditsOverwritten: number;
  localOnlyPreserved: number;
  outOfScopePreserved: number;
};

export function validateRatingImportRequest(input: {
  action: RatingImportAction;
  importMode: ImportMode;
  operationId?: string | null;
  exactMirrorLocalOnly?: boolean;
  confirmComplete?: boolean;
  confirmExactMirror?: boolean;
}) {
  const exactMirror = input.exactMirrorLocalOnly ?? false;
  if (exactMirror && input.importMode !== 'complete') {
    throw new Error('--exact-mirror-local-only requires --mode complete.');
  }
  if (input.action === 'apply' && !input.operationId) {
    throw new Error('--apply requires the operation ID printed by a successful preview.');
  }
  if (input.action === 'apply' && input.importMode === 'complete' && !input.confirmComplete) {
    throw new Error('Review a preview and pass --confirm-complete to apply a complete snapshot.');
  }
  if (input.confirmComplete && input.importMode !== 'complete') {
    throw new Error('--confirm-complete only applies to complete snapshots.');
  }
  if (input.confirmComplete && input.action !== 'apply') {
    throw new Error('--confirm-complete is only valid with --apply.');
  }
  if (input.confirmExactMirror && !exactMirror) {
    throw new Error('--confirm-exact-mirror requires --exact-mirror-local-only.');
  }
  if (input.confirmExactMirror && input.action !== 'apply') {
    throw new Error('--confirm-exact-mirror is only valid with --apply.');
  }
  if (exactMirror && input.action === 'apply' && !input.confirmExactMirror) {
    throw new Error('Pass --confirm-exact-mirror after reviewing the exact-mirror preview.');
  }
}

export function planRatingReconciliation(input: {
  mode: ImportMode;
  identityComplete?: boolean;
  scopeSource?: string;
  previousSource: readonly SourceRating[];
  current: readonly CurrentRating[];
  incoming: readonly ImportedRating[];
  previouslySeen?: ReadonlySet<string>;
  exactMirrorLocalOnly?: boolean;
}): { rows: RatingReconciliation[]; summary: RatingReconciliationSummary } {
  const identityComplete = input.identityComplete ?? true;
  const scopeSource = input.scopeSource ?? 'imdb-import';
  for (const [label, entries] of [
    ['previous source', input.previousSource],
    ['current rating', input.current],
    ['incoming import', input.incoming],
  ] as const) {
    const ids = entries.map(row => row.titleId);
    if (ids.some(id => !id) || new Set(ids).size !== ids.length) {
      throw new Error(`${label} contains a missing or duplicate canonical title ID.`);
    }
  }
  if (input.incoming.some(row => !isValidPersonalRating(row.rating))) {
    throw new Error('Incoming snapshot contains an invalid personal rating.');
  }
  const previous = new Map(input.previousSource.map(row => [row.titleId, row]));
  const current = new Map(input.current.map(row => [row.titleId, row]));
  const incoming = new Map(input.incoming.map(row => [row.titleId, row]));
  const previouslySeen = input.previouslySeen ?? new Set(previous.keys());
  const rows: RatingReconciliation[] = [];

  for (const [titleId, imported] of incoming) {
    const oldSource = previous.get(titleId);
    const local = current.get(titleId);
    const localRating = local?.rating ?? null;
    const localEditOverwritten = oldSource
      ? localRating !== oldSource.rating && localRating !== imported.rating
      : localRating !== null && localRating !== imported.rating;
    let operation: ReconciliationOperation;
    if (!oldSource && previouslySeen.has(titleId)) operation = 'restore';
    else if (localRating === imported.rating) operation = 'unchanged';
    else if (localRating === null) operation = oldSource ? 'restore' : 'add';
    else operation = 'update';
    rows.push({
      titleId,
      operation,
      previousSourceRating: oldSource?.rating ?? null,
      currentRating: localRating,
      incomingRating: imported.rating,
      localEditOverwritten,
      localOnlyPreserved: false,
    });
  }

  if (input.mode === 'complete' && identityComplete) {
    for (const oldSource of previous.values()) {
      if (incoming.has(oldSource.titleId)) continue;
      const local = current.get(oldSource.titleId);
      const sourcePrefix = `${scopeSource.split(':')[0]}`;
      const currentFromOtherImport = Boolean(!input.exactMirrorLocalOnly && local?.source &&
        /-import(?::|$)/.test(local.source) &&
        local.source !== scopeSource &&
        local.source !== sourcePrefix);
      const operation = local?.rating == null ? 'unchanged'
        : currentFromOtherImport ? 'preserve-out-of-scope' : 'remove';
      rows.push({
        titleId: oldSource.titleId,
        operation,
        previousSourceRating: oldSource.rating,
        currentRating: local?.rating ?? null,
        incomingRating: null,
        localEditOverwritten: operation === 'remove' && local?.rating != null,
        localOnlyPreserved: false,
      });
    }

    if (input.exactMirrorLocalOnly) {
      for (const local of current.values()) {
        if (local.rating === null || incoming.has(local.titleId) || previous.has(local.titleId)) continue;
        rows.push({
          titleId: local.titleId,
          operation: 'remove',
          previousSourceRating: null,
          currentRating: local.rating,
          incomingRating: null,
          localEditOverwritten: true,
          localOnlyPreserved: false,
        });
      }
    } else {
      const affected = new Set(rows.map(row => row.titleId));
      for (const local of current.values()) {
        if (local.rating === null || incoming.has(local.titleId) || previous.has(local.titleId) || affected.has(local.titleId)) continue;
        rows.push({
          titleId: local.titleId,
          operation: 'preserve-local',
          previousSourceRating: null,
          currentRating: local.rating,
          incomingRating: null,
          localEditOverwritten: false,
          localOnlyPreserved: true,
        });
      }
    }
  }

  const summary = rows.reduce<RatingReconciliationSummary>((counts, row) => {
    if (row.operation === 'add') counts.additions += 1;
    if (row.operation === 'update') counts.updates += 1;
    if (row.operation === 'remove') counts.removals += 1;
    if (row.operation === 'restore') counts.restorations += 1;
    if (row.operation === 'unchanged' || row.operation === 'preserve-local' ||
        row.operation === 'preserve-out-of-scope') counts.unchanged += 1;
    if (row.localEditOverwritten) counts.localEditsOverwritten += 1;
    if (row.localOnlyPreserved) counts.localOnlyPreserved += 1;
    if (row.operation === 'preserve-out-of-scope') counts.outOfScopePreserved += 1;
    return counts;
  }, {
    additions: 0, updates: 0, removals: 0, restorations: 0, unchanged: 0,
    localEditsOverwritten: 0, localOnlyPreserved: 0, outOfScopePreserved: 0,
  });
  return { rows, summary };
}

export type SyncClassification =
  | 'synced' | 'added-locally' | 'changed-locally' | 'removed-locally'
  | 'awaiting-verification' | 'verified' | 'discrepancy' | 'identity-unresolved' | 'baseline-unknown';

export function classifyRatingSync(input: {
  baselineKnown: boolean;
  baselineRating: RatingValue;
  currentRating: RatingValue;
  currentRevision: number;
  imdbTitleId: string | null;
  acknowledgement?: {
    desiredRating: RatingValue;
    acknowledgedRevision: number;
    verificationStatus: 'awaiting_verification' | 'verified' | 'discrepancy';
  } | null;
}): SyncClassification {
  if (!input.imdbTitleId) return 'identity-unresolved';
  const acknowledgement = input.acknowledgement;
  if (acknowledgement?.verificationStatus === 'discrepancy') return 'discrepancy';
  if (acknowledgement && acknowledgement.acknowledgedRevision === input.currentRevision &&
      acknowledgement.desiredRating === input.currentRating) {
    if (acknowledgement.verificationStatus === 'verified') return 'verified';
    if (acknowledgement.verificationStatus === 'awaiting_verification') return 'awaiting-verification';
  }
  if (!input.baselineKnown) return 'baseline-unknown';
  if (input.baselineRating === input.currentRating) return 'synced';
  if (input.baselineRating === null && input.currentRating !== null) return 'added-locally';
  if (input.baselineRating !== null && input.currentRating === null) return 'removed-locally';
  return 'changed-locally';
}

export function ratingSyncDesiredAction(baseline: RatingValue, current: RatingValue) {
  if (current === null) return 'REMOVE_RATING' as const;
  if (baseline === null) return 'ADD_RATING' as const;
  return 'UPDATE_RATING' as const;
}

export function ratingNeedsMutation(current: RatingValue, incoming: number | null) {
  return current !== incoming;
}

export function hasRatingSyncDifference(
  baselineKnown: boolean,
  baseline: RatingValue,
  current: RatingValue,
) {
  return baselineKnown && baseline !== current;
}

export function snapshotRetryDecision(
  existing: {
    fileChecksum: string;
    importMode: ImportMode;
    exactMirrorLocalOnly?: boolean;
    reconciliationStatus: string;
  } | null,
  request: { fileChecksum: string; importMode: ImportMode; exactMirrorLocalOnly?: boolean },
): 'new-operation' | 'resume-preview' | 'already-applied' {
  if (!existing) return 'new-operation';
  if (existing.fileChecksum !== request.fileChecksum || existing.importMode !== request.importMode ||
      Boolean(existing.exactMirrorLocalOnly) !== Boolean(request.exactMirrorLocalOnly)) {
    throw new Error('The operation ID is already bound to a different file, mode, or mirror option.');
  }
  return existing.reconciliationStatus === 'applied' ? 'already-applied' : 'resume-preview';
}
