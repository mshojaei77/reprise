import { describe, expect, it } from 'vitest';
import { historyConfirmations, historyDecisionChanges, historyUndoItems } from './history-import-state';

describe('personal history import decisions', () => {
  const entries = [
    { externalId: 'tt0001', mediaId: 'media-1' },
    { externalId: 'tt0002', mediaId: 'media-2', decision: 'excluded' as const },
    { externalId: 'tt0003', mediaId: 'media-3', decision: 'confirmed_unknown_dates' as const, batchId: 'batch-1' },
    { externalId: 'tt0004', mediaId: null },
  ];

  it('confirms only matched titles still awaiting a history decision', () => {
    expect(historyConfirmations(entries)).toEqual([entries[0]]);
  });

  it('confirms only selected reviewable titles and rejects unknown selections', () => {
    expect(historyConfirmations(entries, ['tt0001'])).toEqual([entries[0]]);
    expect(historyConfirmations(entries, ['tt0002'])).toEqual([]);
    expect(historyConfirmations(entries, ['tt9999'])).toBeNull();
  });

  it('excludes only reviewable titles and can restore excluded titles', () => {
    expect(historyDecisionChanges(entries, ['tt0001', 'tt0003'], 'excluded')).toEqual([entries[0]]);
    expect(historyDecisionChanges(entries, ['tt0002'], 'reviewing')).toEqual([entries[1]]);
    expect(historyDecisionChanges(entries, ['tt9999'], 'excluded')).toBeNull();
  });

  it('undoes only titles still associated with the active confirmation batch', () => {
    const batchItems = [
      { externalId: 'tt0001', eventId: 'event-1' },
      { externalId: 'tt0003', eventId: 'event-3' },
    ];
    const decisions = new Map([
      ['tt0001', { decision: 'confirmed_unknown_dates' as const, batchId: 'batch-1' }],
      ['tt0003', { decision: 'confirmed_unknown_dates' as const, batchId: 'batch-2' }],
    ]);

    expect(historyUndoItems(batchItems, decisions, 'batch-1')).toEqual([batchItems[0]]);
  });
});
