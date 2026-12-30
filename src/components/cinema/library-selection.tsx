'use client';

import { createContext, useContext, useState, type ReactNode } from 'react';
import { FiCheck, FiPlus, FiRotateCcw, FiX } from 'react-icons/fi';
import {
  batchCollectionMembership, confirmSelectedTitlesWatched, saveSelectedTitlesRating, undoInteractionMutation,
} from '@/lib/cinema/actions';
import { sendFeedback, undoFeedback } from './card-actions';

type CollectionOption = { id: string; name: string };
type UndoState =
  | { kind: 'events'; eventIds: string[] }
  | { kind: 'mutation'; mutationId: string }
  | { kind: 'collection'; collectionId: string; mediaIds: string[]; operation: 'add' | 'remove' };
type SelectionContextValue = { selected: ReadonlySet<string>; toggle: (id: string) => void };
const SelectionContext = createContext<SelectionContextValue | null>(null);

export function LibrarySelectionProvider({ children, mediaIds, ratingsById, collections }: {
  children: ReactNode; mediaIds: string[]; ratingsById: Record<string, number | null>; collections: CollectionOption[];
}) {
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [collectionId, setCollectionId] = useState(collections[0]?.id ?? '');
  const [rating, setRating] = useState('');
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState('');
  const [undo, setUndo] = useState<UndoState | null>(null);
  const selected = new Set(selectedIds);
  const unratedSelectedCount = selectedIds.filter(id => ratingsById[id] == null).length;

  function toggle(id: string) {
    setSelectedIds(current => current.includes(id) ? current.filter(item => item !== id) : [...current, id]);
    setMessage('');
  }

  async function applyFeedback(name: string, value: string, label: string) {
    if (!selectedIds.length || pending) return;
    setPending(true);
    setMessage('');
    try {
      const results = await Promise.all(selectedIds.map(id => sendFeedback(id, name, value)));
      const eventIds = results.flatMap(result => !result.error && result.undoEventId ? [result.undoEventId] : []);
      const failed = results.length - eventIds.length;
      if (eventIds.length) setUndo({ kind: 'events', eventIds });
      setMessage(failed ? `${eventIds.length} of ${results.length} saved to ${label}; ${failed} failed.`
        : `${eventIds.length} title${eventIds.length === 1 ? '' : 's'} ${label}.`);
      setSelectedIds([]);
    } catch { setMessage('Could not save the selected titles. Check your connection and try again.'); }
    finally { setPending(false); }
  }

  async function applyCollection() {
    if (!selectedIds.length || !collectionId || pending) return;
    setPending(true);
    setMessage('');
    try {
      const result = await batchCollectionMembership({ collectionId, mediaIds: selectedIds, operation: 'add' });
      if (result.error) { setMessage(result.message); return; }
      const addedIds = result.changedIds ?? [];
      if (addedIds.length) setUndo({ kind: 'collection', collectionId, mediaIds: addedIds, operation: 'remove' });
      setMessage(result.message);
      setSelectedIds([]);
    } catch { setMessage('Could not update the collection. Try again.'); }
    finally { setPending(false); }
  }

  async function markSelectedWatched() {
    if (!selectedIds.length || pending) return;
    if (unratedSelectedCount > 0 && !rating) {
      setMessage(`Choose a fallback rating for the ${unratedSelectedCount} unrated title${unratedSelectedCount === 1 ? '' : 's'}.`);
      return;
    }
    if (!window.confirm(`Confirm ${selectedIds.length} selected title${selectedIds.length === 1 ? '' : 's'} as watched?`)) return;
    setPending(true);
    setMessage('');
    try {
      const result = await confirmSelectedTitlesWatched(selectedIds, unratedSelectedCount ? rating : null);
      if (result.error || !result.undoMutationId) { setMessage(result.message); return; }
      setUndo({ kind: 'mutation', mutationId: result.undoMutationId });
      setMessage(result.message);
      setSelectedIds([]);
    } catch { setMessage('Could not confirm the selected titles. No changes were saved.'); }
    finally { setPending(false); }
  }

  async function saveSelectedRating() {
    if (!selectedIds.length || !rating || pending) return;
    setPending(true);
    setMessage('');
    try {
      const result = await saveSelectedTitlesRating(selectedIds, rating);
      if (result.error) { setMessage(result.message); return; }
      if (result.undoMutationId) setUndo({ kind: 'mutation', mutationId: result.undoMutationId });
      setMessage(result.message);
      setSelectedIds([]);
    } catch { setMessage('Could not save the selected ratings. No changes were saved.'); }
    finally { setPending(false); }
  }

  async function undoLastAction() {
    if (!undo || pending) return;
    setPending(true);
    setMessage('');
    try {
      if (undo.kind === 'events') {
        const results = await Promise.all(undo.eventIds.map(undoFeedback));
        const restored = results.filter(result => !result.error).length;
        const failed = results.length - restored;
        setMessage(failed ? `${restored} actions undone; ${failed} could not be undone.` : 'Batch action undone.');
      } else if (undo.kind === 'collection') {
        const result = await batchCollectionMembership({ collectionId: undo.collectionId, mediaIds: undo.mediaIds, operation: undo.operation });
        if (result.error) { setMessage(result.message); return; }
        setMessage(`Collection change undone for ${result.changedIds?.length ?? 0} titles.`);
      } else {
        const form = new FormData();
        form.set('mutationId', undo.mutationId);
        const result = await undoInteractionMutation({ message: '' }, form);
        if (result.error) { setMessage(result.message); return; }
        setMessage(result.message);
      }
      setUndo(null);
    } catch { setMessage('Could not undo the batch action. Refresh and retry.'); }
    finally { setPending(false); }
  }

  return <SelectionContext.Provider value={{ selected, toggle }}>
    <div className="library-selection-workspace">
      {children}
      {selectedIds.length > 0 && <div className="library-bulk-bar" role="region" aria-label="Selected title actions">
        <strong>{selectedIds.length} selected</strong>
        <button type="button" className="library-bulk-select-all" disabled={pending}
          onClick={() => setSelectedIds(current => current.length === mediaIds.length ? [] : [...mediaIds])}>
          {selectedIds.length === mediaIds.length ? 'Clear selection' : 'Select this page'}
        </button>
        {collections.length > 0 && <div className="library-bulk-collection">
          <label><span className="sr-only">Collection</span><select value={collectionId} onChange={event => setCollectionId(event.target.value)}>
            {collections.map(collection => <option key={collection.id} value={collection.id}>{collection.name}</option>)}
          </select></label>
          <button type="button" disabled={pending || !collectionId} onClick={applyCollection}><FiPlus /> Add to collection</button>
        </div>}
        <button type="button" disabled={pending} onClick={() => applyFeedback('watchlist', 'on', 'saved to watchlist')}>Add to watchlist</button>
         <button type="button" disabled={pending} onClick={markSelectedWatched}>
           Mark watched{unratedSelectedCount ? ` · rate ${unratedSelectedCount}` : ''}
         </button>
        <button type="button" disabled={pending} onClick={() => applyFeedback('loved', 'on', 'added to favorites')}>Favorite</button>
         <label className="library-bulk-rate"><span className="sr-only">Rating or fallback for selected titles</span>
           <input type="number" min={1} max={10} step="0.1" inputMode="decimal" placeholder="Rating / fallback"
             value={rating} onChange={event => setRating(event.target.value)} />
         </label>
         <button type="button" disabled={pending || !rating} onClick={saveSelectedRating}>Save rating</button>
        {undo && <button type="button" className="library-bulk-undo" disabled={pending} onClick={undoLastAction}><FiRotateCcw /> Undo</button>}
        <button type="button" className="library-bulk-close" disabled={pending} aria-label="Clear selected titles" onClick={() => setSelectedIds([])}><FiX /></button>
        {message && <span className="library-bulk-message" role="status">{pending ? 'Saving… ' : ''}{message}</span>}
      </div>}
    </div>
  </SelectionContext.Provider>;
}

export function SelectableMedia({ mediaId, title, children }: { mediaId: string; title: string; children: ReactNode }) {
  const selection = useContext(SelectionContext);
  if (!selection) return <>{children}</>;
  const checked = selection.selected.has(mediaId);
  return <div className={`library-selectable-card${checked ? ' selected' : ''}`}>
    <button type="button" className="library-select-toggle" aria-label={`${checked ? 'Deselect' : 'Select'} ${title}`}
      aria-pressed={checked} onClick={() => selection.toggle(mediaId)}>
      {checked && <FiCheck aria-hidden="true" />}
    </button>
    {children}
  </div>;
}
