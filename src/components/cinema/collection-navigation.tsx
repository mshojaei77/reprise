import Link from 'next/link';
import { FiFolder, FiPlus } from 'react-icons/fi';
import { SafeImage } from './safe-image';
import { artwork, titlesById } from '@/lib/cinema/catalog';

export async function CollectionNavigation({ collections }: {
  collections: readonly { id: string; name: string; count: number; cover: string | null; folderId: string | null; folderName: string | null }[];
}) {
  const titles = await titlesById(collections.flatMap(collection => collection.cover ? [collection.cover] : []));
  const entries = await Promise.all(collections.map(async collection => {
    const title = collection.cover ? titles.get(collection.cover) : null;
    return { ...collection, image: title ? await artwork(title.id) ?? title.posterUrl ?? null : null, mediaId: title?.id };
  }));
  const grouped = new Map<string, { name: string | null; items: typeof entries }>();
  for (const entry of entries) {
    const key = entry.folderId ?? 'unfiled';
    const group = grouped.get(key) ?? { name: entry.folderName, items: [] };
    group.items.push(entry);
    grouped.set(key, group);
  }
  return <section className="sidebar-collections" aria-label="Personal collections">
    <div className="sidebar-collections-heading"><h2>Collections</h2>
      <Link href="/library?create=1#new-collection" className="sidebar-collection-add" aria-label="Create collection" title="Create collection"><FiPlus /></Link>
    </div>
    {entries.length ? <div className="sidebar-collection-groups">{[...grouped].map(([key, group]) => <section key={key}>
      {group.name && <h3 className="sidebar-collection-folder">{group.name}</h3>}
      <nav className="sidebar-collection-list" aria-label={group.name ? `${group.name} collections` : 'Saved collections'}>
        {group.items.map(collection => <Link key={collection.id} href={`/library/collections/${collection.id}`} prefetch={false}
          className="sidebar-collection-link" title={collection.name}>
          <span className="sidebar-collection-cover">{collection.image ? <SafeImage alt="" src={collection.image} mediaId={collection.mediaId}
            assetType="poster" fill unoptimized sizes="42px" loading="lazy" /> : <FiFolder aria-hidden="true" />}</span>
          <span className="sidebar-collection-copy"><strong>{collection.name}</strong><small>{collection.count} {collection.count === 1 ? 'title' : 'titles'}</small></span>
        </Link>)}
      </nav>
    </section>)}</div> : <p className="collection-empty"><Link href="/library?create=1#new-collection">Create your first collection</Link></p>}
  </section>;
}
