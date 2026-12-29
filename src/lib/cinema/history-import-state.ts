export type HistoryImportDecision = 'reviewing' | 'confirmed_unknown_dates' | 'excluded';

type HistoryImportEntry = {
  externalId: string;
  mediaId: string | null;
  decision?: HistoryImportDecision;
};

export function historyConfirmations(
  entries: readonly HistoryImportEntry[],
  selectedExternalIds?: readonly string[],
) {
  const selected = selectedExternalIds === undefined ? null : new Set(selectedExternalIds);
  if (selected?.size && [...selected].some(id => !entries.some(entry => entry.externalId === id))) return null;
  return entries.filter(entry => entry.mediaId !== null &&
    (entry.decision ?? 'reviewing') === 'reviewing' &&
    (selected === null || selected.has(entry.externalId)));
}

export function historyDecisionChanges(
  entries: readonly HistoryImportEntry[],
  selectedExternalIds: readonly string[],
  decision: 'excluded' | 'reviewing',
) {
  const selected = new Set(selectedExternalIds);
  if ([...selected].some(id => !entries.some(entry => entry.externalId === id))) return null;
  const current = decision === 'excluded' ? 'reviewing' : 'excluded';
  return entries.filter(entry => selected.has(entry.externalId) && (entry.decision ?? 'reviewing') === current);
}

export function historyUndoItems<T extends { externalId: string }>(
  batchItems: readonly T[],
  decisions: ReadonlyMap<string, { decision: HistoryImportDecision; batchId: string | null }>,
  batchId: string,
) {
  return batchItems.filter(item => {
    const current = decisions.get(item.externalId);
    return current?.decision === 'confirmed_unknown_dates' && current.batchId === batchId;
  });
}
