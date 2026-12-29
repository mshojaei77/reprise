import Link from 'next/link';
import { FiFolder } from 'react-icons/fi';

export function CollectionNavigation({ collections }: { collections: readonly { id: string; name: string }[] }) {
  return <section className="sidebar-collections" aria-label="Personal collections">
    <h2>Collections</h2>
    {collections.length ? <nav className="side-links" aria-label="Saved collections">
      {collections.map(collection => <Link key={collection.id} href={`/library/collections/${collection.id}`} prefetch={false}>
        <FiFolder aria-hidden="true" /><span>{collection.name}</span>
      </Link>)}
    </nav> : <p className="collection-empty"><Link href="/library">Create your first collection</Link></p>}
  </section>;
}
