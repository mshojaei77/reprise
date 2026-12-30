import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { and, eq } from 'drizzle-orm';
import { ActionForm } from '@/components/cinema/forms';
import { Empty, Hero, MediaCard } from '@/components/cinema/ui';
import {
  changeCollection, refreshSmartWatchlistNow, setGeneratedCollectionArchived, setGeneratedCollectionPinned,
  setSmartWatchlistFrozen, updateSmartWatchlist,
} from '@/lib/cinema/actions';
import { param, UUID, type Params } from '@/lib/cinema/catalog';
import { activeProfile } from '@/lib/local-session';
import { getDatabase } from '@/lib/db/connection';
import { collections, collectionItems, media } from '@/lib/db/schema';
import { collectionFolderList } from '@/lib/cinema/personal';
import { smartWatchlistForProfile } from '@/lib/cinema/smart-watchlists';
import { CollectionEnhancements } from '@/components/cinema/collection-enhancements';

export default async function CollectionPage({ params, searchParams }: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Params>;
}) {
  const profile = await activeProfile();
  if (!profile) redirect('/profile');
  const [{ id }, query] = await Promise.all([params, searchParams]);
  const db = getDatabase();
  if (!db || !UUID.test(id)) notFound();
  const [collection] = await db.select().from(collections).where(and(eq(collections.id, id), eq(collections.profileId, profile)));
  if (!collection) notFound();
  const folders = await collectionFolderList(profile);
  if (collection.collectionType === 'smart') {
    const smart = await smartWatchlistForProfile(profile, id);
    if (!smart) notFound();
    return <main className="cinema-page">
      <Link className="cinema-text-link" href="/watchlist">Back to Watchlist</Link>
      <Hero title={smart.name} label="Smart Watchlist">
        <p>{smart.smartPrompt}</p>
        <p className="cinema-meta">{smart.items.length} current matches · {smart.archived ? 'Archived' : smart.frozen ? 'Frozen' : `${smart.refreshPolicy} refresh`}</p>
      </Hero>
      <div className="cinema-row">
        <details><summary className="cinema-button">Edit specification</summary>
          <ActionForm action={updateSmartWatchlist} label="Save specification">
            <input type="hidden" name="id" value={id} />
            <label>Name<input name="name" defaultValue={smart.name} required maxLength={100} /></label>
            <label>Request<textarea name="prompt" defaultValue={smart.smartPrompt ?? ''} required minLength={5} maxLength={400} rows={3} /></label>
            <label>Refresh<select name="refreshPolicy" defaultValue={smart.refreshPolicy}>
              <option value="manual">Manual</option><option value="daily">Daily</option><option value="weekly">Weekly</option>
            </select></label>
          </ActionForm>
        </details>
        <ActionForm action={refreshSmartWatchlistNow} label="Refresh now" inline>
          <input type="hidden" name="id" value={id} />
        </ActionForm>
        <ActionForm action={setSmartWatchlistFrozen} label={smart.frozen ? 'Resume refresh' : 'Freeze list'} inline>
          <input type="hidden" name="id" value={id} /><input type="hidden" name="frozen" value={String(!smart.frozen)} />
        </ActionForm>
        <ActionForm action={setGeneratedCollectionPinned} label={smart.pinned ? 'Unpin' : 'Pin below navigation'} inline>
          <input type="hidden" name="id" value={id} /><input type="hidden" name="pinned" value={String(!smart.pinned)} />
        </ActionForm>
        <MoveCollectionForm collectionId={id} folderId={collection.folderId} folders={folders} />
        <ActionForm action={setGeneratedCollectionArchived} label={smart.archived ? 'Restore' : 'Archive'}
          confirm={smart.archived ? undefined : `Archive “${smart.name}”? You can restore it later from Watchlist.`} inline>
          <input type="hidden" name="id" value={id} /><input type="hidden" name="archived" value={String(!smart.archived)} />
        </ActionForm>
        <ActionForm action={changeCollection} label="Delete" confirm={`Delete “${smart.name}”? Your ratings and title history will stay unchanged.`} inline>
          <input type="hidden" name="id" value={id} /><input type="hidden" name="operation" value="delete" />
        </ActionForm>
      </div>
      {smart.items.length ? <div className="cinema-grid">{smart.items.map((item, position) => <MediaCard key={item.title.id}
        title={item.title} context="discovery" exposureSurface={`smart_watchlist:${id}`} recommendationSource="smart_watchlist"
        generatedCollectionId={id} generatedCollectionType="smart" position={position} />)}</div>
        : <Empty><p>No current recommendations match this specification. Refine the request or add more taste evidence.</p></Empty>}
    </main>;
  }
  if (collection.collectionType === 'mix') {
    const mix = await smartWatchlistForProfile(profile, id);
    if (!mix) notFound();
    return <main className="cinema-page">
      <Link className="cinema-text-link" href="/discover?view=mixes">Back to Cinema Mixes</Link>
      <Hero title={mix.name} label="Personal Cinema Mix">
        <p>{mix.smartPrompt}</p>
        <p className="cinema-meta">{mix.items.length} current titles · {mix.archived ? 'Archived' : mix.frozen ? 'Frozen' : `${mix.refreshPolicy} refresh`}</p>
      </Hero>
      <div className="cinema-row">
        <ActionForm action={refreshSmartWatchlistNow} label="Refresh mix" inline>
          <input type="hidden" name="id" value={id} />
        </ActionForm>
        <ActionForm action={setSmartWatchlistFrozen} label={mix.frozen ? 'Resume refresh' : 'Freeze mix'} inline>
          <input type="hidden" name="id" value={id} /><input type="hidden" name="frozen" value={String(!mix.frozen)} />
        </ActionForm>
        <ActionForm action={setGeneratedCollectionPinned} label={mix.pinned ? 'Unpin' : 'Pin below navigation'} inline>
          <input type="hidden" name="id" value={id} /><input type="hidden" name="pinned" value={String(!mix.pinned)} />
        </ActionForm>
        <MoveCollectionForm collectionId={id} folderId={collection.folderId} folders={folders} />
        <ActionForm action={setGeneratedCollectionArchived} label={mix.archived ? 'Restore' : 'Archive'}
          confirm={mix.archived ? undefined : `Archive “${mix.name}”? You can restore it from Discover.`} inline>
          <input type="hidden" name="id" value={id} /><input type="hidden" name="archived" value={String(!mix.archived)} />
        </ActionForm>
      </div>
      {mix.items.length ? <div className="cinema-grid">{mix.items.map((item, position) => <MediaCard key={item.title.id}
        title={item.title} context="discovery" exposureSurface={`mix:${id}`} recommendationSource="cinema_mix"
        generatedCollectionId={id} generatedCollectionType="mix" position={position} />)}</div>
        : <Empty><p>This mix is refreshing from your existing recommendations. You can keep browsing while the current snapshot fills.</p></Empty>}
    </main>;
  }
  const items = await db.select({ title: media }).from(collectionItems).innerJoin(media, eq(collectionItems.mediaId, media.id))
    .where(eq(collectionItems.collectionId, id)).orderBy(collectionItems.position, collectionItems.mediaId);
  async function remove(previous: { message: string; error?: boolean }, form: FormData) {
    'use server';
    const feedback = await changeCollection(previous, form);
    if (!feedback.error) redirect('/library');
    return feedback;
  }
  return <main className="cinema-page">
    <Link className="cinema-text-link" href="/library">Back to library</Link>
    <Hero title={collection.name} label="Personal collection"><p>{items.length} titles</p></Hero>
    <Link className="cinema-button" href={param(query, 'enhance') === '1' ? `/library/collections/${id}` : `/library/collections/${id}?enhance=1`} prefetch={false}>
      {param(query, 'enhance') === '1' ? 'Close Smart Enhance' : 'Find complementary titles'}
    </Link>
    <div className="cinema-row">
      <MoveCollectionForm collectionId={id} folderId={collection.folderId} folders={folders} />
      <ActionForm action={changeCollection} label="Rename" inline>
        <input type="hidden" name="id" value={id} /><input type="hidden" name="operation" value="rename" />
        <input className="cinema-input" name="name" aria-label="Collection name" defaultValue={collection.name} required maxLength={100} />
      </ActionForm>
      <ActionForm action={remove} label="Delete collection" confirm="Delete this collection? Its titles will stay in your library." inline>
        <input type="hidden" name="id" value={id} /><input type="hidden" name="operation" value="delete" />
      </ActionForm>
    </div>
    {items.length ? <div className="cinema-grid">{items.map(({ title }, index) => <article className="cinema-stack" key={title.id}>
      <MediaCard title={title} /><div className="cinema-row">
        {(Object.entries({ up: 'Move up', down: 'Move down', remove: 'Remove' })).filter(([key]) =>
          !(key === 'up' && index === 0) && !(key === 'down' && index === items.length - 1)).map(([key, label]) =>
          <ActionForm key={key} action={changeCollection} label={label} inline><input type="hidden" name="id" value={id} />
            <input type="hidden" name="mediaId" value={title.id} /><input type="hidden" name="operation" value={key} />
          </ActionForm>)}
      </div>
    </article>)}</div> : <Empty><p>This collection is empty. Add titles from the library or a title’s detail page.</p></Empty>}
    {param(query, 'enhance') === '1' && <CollectionEnhancements profile={profile} collectionId={id} />}
  </main>;
}

function MoveCollectionForm({ collectionId, folderId, folders }: {
  collectionId: string; folderId: string | null; folders: Array<{ id: string; name: string; position: number }>;
}) {
  return <ActionForm action={changeCollection} label="Move to folder" inline>
    <input type="hidden" name="id" value={collectionId} /><input type="hidden" name="operation" value="folder" />
    <label className="sr-only">Collection folder<select name="folderId" defaultValue={folderId ?? ''}>
      <option value="">No folder</option>{folders.map(folder => <option key={folder.id} value={folder.id}>{folder.name}</option>)}
    </select></label>
  </ActionForm>;
}
