import { eq } from 'drizzle-orm';
import { ActionForm } from '@/components/cinema/forms';
import { Empty, MediaCard } from '@/components/cinema/ui';
import { getDatabase } from '@/lib/db/connection';
import { collectionItems } from '@/lib/db/schema';
import { changeCollection } from '@/lib/cinema/actions';
import { personalMatches } from '@/lib/cinema/discovery';
import { titlesById } from '@/lib/cinema/catalog';

export async function CollectionEnhancements({ profile, collectionId }: { profile: string; collectionId: string }) {
  const db = getDatabase();
  if (!db) return null;
  const saved = await db.select({ mediaId: collectionItems.mediaId }).from(collectionItems)
    .where(eq(collectionItems.collectionId, collectionId)).limit(50);
  const savedIds = new Set(saved.map(item => item.mediaId));
  if (!savedIds.size) return <section className="cinema-panel"><h2>Smart Enhance</h2><p>Add a few titles first. Watchify will suggest related recommendations based on your saved titles and Cinema DNA.</p></section>;
  const matches = await personalMatches(profile, 120);
  const titleMap = await titlesById([...savedIds, ...matches.map(match => match.id)]);
  const savedTitles = [...savedIds].map(id => titleMap.get(id)).filter((title): title is NonNullable<typeof title> => Boolean(title));
  const suggestions = matches.flatMap(match => {
    if (savedIds.has(match.id)) return [];
    const title = titleMap.get(match.id);
    if (!title) return [];
    const shared = [...(title.genres ?? []), ...(title.themes ?? []), ...(title.directors ?? []), ...(title.actors ?? [])]
      .filter(value => savedTitles.some(savedTitle =>
        [...(savedTitle.genres ?? []), ...(savedTitle.themes ?? []), ...(savedTitle.directors ?? []), ...(savedTitle.actors ?? [])]
          .some(savedValue => savedValue.toLocaleLowerCase('en-US') === value.toLocaleLowerCase('en-US'))));
    const uniqueShared = [...new Set(shared)];
    return uniqueShared.length ? [{ title, reason: `Related through ${uniqueShared.slice(0, 2).join(' · ')}` }] : [];
  }).slice(0, 6);
  return <section className="cinema-stack">
    <div className="section-head"><h2>Smart Enhance</h2><p>Suggestions stay separate until you add one.</p></div>
    {suggestions.length ? <div className="cinema-grid">{suggestions.map(({ title, reason }, position) => <article className="cinema-stack" key={title.id}>
      <MediaCard title={title} reason={reason} context="discovery" exposureSurface={`collection_enhance:${collectionId}`}
        recommendationSource="collection_enhancement" position={position} />
      <ActionForm action={changeCollection} label="Add to this collection" inline>
        <input type="hidden" name="id" value={collectionId} />
        <input type="hidden" name="mediaId" value={title.id} />
        <input type="hidden" name="operation" value="add" />
      </ActionForm>
    </article>)}</div> : <Empty><p>No related recommendations are available from the current production taste snapshot.</p></Empty>}
  </section>;
}
