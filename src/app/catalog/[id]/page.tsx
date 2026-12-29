import Link from 'next/link';
import { notFound } from 'next/navigation';
import { and, asc, eq, sql } from 'drizzle-orm';
import { getDatabase } from '@/lib/db/connection';
import { media, mediaProviderMetadata } from '@/lib/db/schema';
import { Tracking } from './tracking';
import { SemanticNeighbors } from './semantic-neighbors';
import { Poster } from './poster';
import { ActionForm } from '@/components/cinema/forms';
import { CardActions } from '@/components/cinema/card-actions';
import { FiPlus } from 'react-icons/fi';
import { Hero, metadata, Panel } from '@/components/cinema/ui';
import { activeProfile } from '@/lib/local-session';
import { collectionList } from '@/lib/cinema/personal';
import { artwork } from '@/lib/cinema/catalog';
import { changeCollection } from '@/lib/cinema/actions';
import { interactionState } from '@/lib/db/schema';

export const dynamic = 'force-dynamic';

export default async function LocalTitle({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(id)) notFound();

  const db = getDatabase();
  if (!db) notFound();
  const [row] = await db.select({
    title: media,
    posterUrl: sql<string | null>`${mediaProviderMetadata.payload}->>'posterUrl'`,
    backdropUrl: sql<string | null>`${mediaProviderMetadata.payload}->>'backdropUrl'`,
    omdbPosterUrl: sql<string | null>`(SELECT omdb_meta.payload->>'posterUrl' FROM media_provider_metadata omdb_meta
      WHERE omdb_meta.media_id = ${media.id} AND omdb_meta.provider = 'omdb' LIMIT 1)`,
    fanartPosterUrl: sql<string | null>`(SELECT fan_meta.payload->>'posterUrl' FROM media_provider_metadata fan_meta
      WHERE fan_meta.media_id = ${media.id} AND fan_meta.provider = 'fanart' LIMIT 1)`,
    fanartBackdropUrl: sql<string | null>`(SELECT fan_meta.payload->>'backdropUrl' FROM media_provider_metadata fan_meta
      WHERE fan_meta.media_id = ${media.id} AND fan_meta.provider = 'fanart' LIMIT 1)`,
  }).from(media).leftJoin(mediaProviderMetadata, and(
    eq(mediaProviderMetadata.mediaId, media.id),
    eq(mediaProviderMetadata.provider, 'tmdb'),
  )).where(eq(media.id, id)).limit(1);
  if (!row) notFound();
  const title = { ...row.title, posterUrl: row.posterUrl, backdropUrl: row.backdropUrl, omdbPosterUrl: row.omdbPosterUrl,
    fanartPosterUrl: row.fanartPosterUrl, fanartBackdropUrl: row.fanartBackdropUrl };

  const children = await db.select({ id: media.id, title: media.title, ordinal: media.ordinal })
    .from(media).where(eq(media.parentId, id)).orderBy(asc(media.ordinal));
  const profile = await activeProfile();
  const [state] = profile ? await db.select().from(interactionState).where(and(
    eq(interactionState.profileId, profile), eq(interactionState.mediaId, id))) : [];
  const lists = await collectionList(profile);

  return (
    <main className="cinema-page">
      <nav aria-label="Title navigation" className="cinema-row">
        <Link href="/discover" className="cinema-text-link">Discover</Link>
        {title.parentId && <Link href={`/catalog/${title.parentId}`} className="cinema-text-link">Parent title</Link>}
      </nav>
      <Hero title={title.title} label={title.kind} mediaId={id} image={await artwork(id, true) ?? title.backdropUrl}
        posterFallbackImage={title.omdbPosterUrl} posterFallbackFanartImage={title.fanartPosterUrl}
        backdropFallbackImage={title.fanartBackdropUrl} featured>
        <p>{metadata(title)}</p>{title.overview && <p>{title.overview}</p>}
        {profile ? <div className="cinema-row">
          <Link className="cinema-button primary" href={`/quick-add?title=${id}`}><FiPlus /> Log activity</Link>
          <CardActions compact id={id} title={title.title} context="library" watched={Boolean(state?.watchCount)}
            saved={Boolean(state?.watchlisted)} revisit={Boolean(state?.wantsToRewatch)} rating={state?.rating} />
        </div> : <Link className="cinema-button primary" href="/profile">Sign in to track this title</Link>}
      </Hero>
      <div className="cinema-split"><div className="cinema-stack">
        <div className="cinema-row"><Poster mediaId={title.id} providerUrl={title.posterUrl}
          fallbackUrls={[title.omdbPosterUrl, title.fanartPosterUrl]} /></div>
        {profile && <Panel title="Your activity"><Tracking mediaId={title.id} /></Panel>}
        <div id="similar"><SemanticNeighbors mediaId={title.id} /></div>
      </div>
      <aside className="cinema-stack">
        <Panel title="Title details">
          {title.releaseDate && <p>Released {title.releaseDate}</p>}
          {title.language && <p>Language: {title.language}</p>}
          {title.directors?.length ? <p>Directed by {title.directors.join(', ')}</p> : null}
          {title.actors?.length ? <p>Cast: {title.actors.join(', ')}</p> : null}
          {title.themes?.length ? <p>Themes: {title.themes.join(', ')}</p> : null}
        </Panel>
        {lists.length > 0 && <Panel title="Collect this title"><ActionForm action={changeCollection} label="Add to collection">
          <input type="hidden" name="operation" value="add" /><input type="hidden" name="mediaId" value={id} />
          <label>Collection<select name="id">{lists.map(list => <option key={list.id} value={list.id}>{list.name}</option>)}</select></label>
        </ActionForm></Panel>}
      </aside></div>
      {children.length > 0 && (
        <section>
          <h2 className="mb-2 text-xl font-bold">{title.kind === 'series' ? 'Seasons' : 'Episodes'}</h2>
          <ol className="space-y-2">
            {children.map((child) => (
              <li key={child.id}>
                <Link href={`/catalog/${child.id}`} className="underline">{child.ordinal}. {child.title}</Link>
              </li>
            ))}
          </ol>
        </section>
      )}
    </main>
  );
}
