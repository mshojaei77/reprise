import Link from 'next/link';
import { and, asc, ilike, inArray, sql } from 'drizzle-orm';
import { getDatabase } from '@/lib/db/connection';
import { media } from '@/lib/db/schema';
import { isOffline } from '@/lib/offline';
import { Hero } from '@/components/cinema/ui';

export const dynamic = 'force-dynamic';
const PAGE_SIZE = 30;

export default async function LocalCatalog({
  searchParams,
}: {
  searchParams: Promise<{ q?: string | string[]; page?: string | string[] }>;
}) {
  const params = await searchParams;
  const query = typeof params.q === 'string' ? params.q.trim().slice(0, 100) : '';
  const requestedPage = typeof params.page === 'string' ? Number(params.page) : 1;
  const page = Number.isSafeInteger(requestedPage) && requestedPage > 0 && requestedPage <= 1000
    ? requestedPage : 1;
  const db = getDatabase();
  const pattern = `%${query.replace(/[\\%_]/g, '\\$&')}%`;

  const titles = db ? await db.select({
    id: media.id, title: media.title, kind: media.kind, releaseDate: media.releaseDate,
  }).from(media).where(and(
    inArray(media.kind, ['movie', 'series']),
    query ? ilike(media.title, pattern) : undefined,
  )).orderBy(asc(sql`lower(${media.title})`), asc(media.id))
    .limit(PAGE_SIZE + 1).offset((page - 1) * PAGE_SIZE) : [];

  return (
    <main className="cinema-page">
      <Hero title="Local catalog"><p>Search your imported movies and series by title.</p>
        <Link href="/discover" className="cinema-button primary">Open Discover</Link></Hero>
      {!isOffline() && <Link href="/provider" className="cinema-text-link">TMDB discovery</Link>}
      {!db ? <p>Set DATABASE_URL to browse the local catalog.</p> : (
        <>
          <form action="/catalog" className="cinema-form"><div className="cinema-filters">
            <label className="search-field">
              Search local titles
              <input name="q" maxLength={100} defaultValue={query} />
            </label>
            <button type="submit" className="cinema-button primary">Search</button>
          </div></form>
          {titles.length === 0 && <p>{query ? 'No matching titles on this page.' : 'No local titles on this page.'}</p>}
          <ul className="cinema-panel cinema-entries">
            {titles.slice(0, PAGE_SIZE).map((title) => (
              <li key={title.id} className="py-3">
                <Link href={`/catalog/${title.id}`} className="underline">{title.title}</Link>
                <span className="ml-2 text-sm text-gray-300">
                  {title.kind === 'movie' ? 'Movie' : 'Series'}
                  {title.releaseDate && ` · ${title.releaseDate.slice(0, 4)}`}
                </span>
              </li>
            ))}
          </ul>
          <nav aria-label="Catalog pages" className="flex gap-4">
            {page > 1 && <Link href={{ pathname: '/catalog', query: { q: query, page: page - 1 } }}>Previous</Link>}
            {titles.length > PAGE_SIZE && page < 1000 && (
              <Link href={{ pathname: '/catalog', query: { q: query, page: page + 1 } }}>Next</Link>
            )}
          </nav>
        </>
      )}
    </main>
  );
}
