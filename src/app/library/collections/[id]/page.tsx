import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { and, eq } from 'drizzle-orm';
import { ActionForm } from '@/components/cinema/forms';
import { Empty, Hero, MediaCard } from '@/components/cinema/ui';
import { changeCollection } from '@/lib/cinema/actions';
import { UUID } from '@/lib/cinema/catalog';
import { activeProfile } from '@/lib/local-session';
import { getDatabase } from '@/lib/db/connection';
import { collections, collectionItems, media } from '@/lib/db/schema';

export default async function CollectionPage({ params }: { params: Promise<{ id: string }> }) {
  const profile = await activeProfile();
  if (!profile) redirect('/profile');
  const { id } = await params;
  const db = getDatabase();
  if (!db || !UUID.test(id)) notFound();
  const [collection] = await db.select().from(collections).where(and(eq(collections.id, id), eq(collections.profileId, profile)));
  if (!collection) notFound();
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
    <div className="cinema-row">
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
  </main>;
}
