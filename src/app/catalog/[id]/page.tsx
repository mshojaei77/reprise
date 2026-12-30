import Link from 'next/link';
import { notFound } from 'next/navigation';
import { and, asc, eq, sql } from 'drizzle-orm';
import { getDatabase } from '@/lib/db/connection';
import { artworkSelections, media, mediaIdentifiers, mediaProviderMetadata } from '@/lib/db/schema';
import { Tracking } from './tracking';
import { SemanticNeighbors } from './semantic-neighbors';
import { ActionForm } from '@/components/cinema/forms';
import { CardActions } from '@/components/cinema/card-actions';
import { FiPlus } from 'react-icons/fi';
import { Hero, metadata, Panel } from '@/components/cinema/ui';
import { activeProfile } from '@/lib/local-session';
import { collectionList } from '@/lib/cinema/personal';
import { artwork, logoArtwork } from '@/lib/cinema/catalog';
import { changeCollection, saveInteraction } from '@/lib/cinema/actions';
import { interactionState } from '@/lib/db/schema';
import { ArtworkSelector, type ArtworkChoice } from '@/components/cinema/artwork-selector';
import { StreamingAvailability } from '@/components/cinema/streaming-availability';
import { parseWatchmodeAvailability } from '@/lib/providers/watchmode';
import { normalizeArtworkSource } from '@/lib/media/artwork-source';
import { artworkFallbackSources, rankProviderFieldObservations, resolveProviderField } from '@/lib/providers/resolve-field';
import { titleFeatureFeedbackOptions } from '@/lib/cinema/feature-feedback';
import { FilmDNA } from '@/components/cinema/filmdna';
import { followedCreators } from '@/lib/cinema/creators';
import { PanelResizeHandle } from '@/components/cinema/panel-resize-handle';
import { SafeImage } from '@/components/cinema/safe-image';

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
    omdbPayload: sql<Record<string, unknown> | null>`(SELECT omdb_meta.payload FROM media_provider_metadata omdb_meta
      WHERE omdb_meta.media_id = ${media.id} AND omdb_meta.provider = 'omdb' LIMIT 1)`,
    fanartPayload: sql<Record<string, unknown> | null>`(SELECT fan_meta.payload FROM media_provider_metadata fan_meta
      WHERE fan_meta.media_id = ${media.id} AND fan_meta.provider = 'fanart' LIMIT 1)`,
    tvmazePayload: sql<Record<string, unknown> | null>`(SELECT tv_meta.payload FROM media_provider_metadata tv_meta
      WHERE tv_meta.media_id = ${media.id} AND tv_meta.provider = 'tvmaze' LIMIT 1)`,
    watchmodePayload: sql<Record<string, unknown> | null>`(SELECT watchmode_meta.payload FROM media_provider_metadata watchmode_meta
      WHERE watchmode_meta.media_id = ${media.id} AND watchmode_meta.provider = 'watchmode' LIMIT 1)`,
    watchmodeStatus: sql<string | null>`(SELECT watchmode_meta.status FROM media_provider_metadata watchmode_meta
      WHERE watchmode_meta.media_id = ${media.id} AND watchmode_meta.provider = 'watchmode' LIMIT 1)`,
    tmdbPayload: mediaProviderMetadata.payload,
  }).from(media).leftJoin(mediaProviderMetadata, and(
    eq(mediaProviderMetadata.mediaId, media.id),
    eq(mediaProviderMetadata.provider, 'tmdb'),
  )).where(eq(media.id, id)).limit(1);
  if (!row) notFound();
  const title = { ...row.title, posterUrl: row.posterUrl, backdropUrl: row.backdropUrl, omdbPosterUrl: row.omdbPosterUrl,
    fanartPosterUrl: row.fanartPosterUrl, fanartBackdropUrl: row.fanartBackdropUrl };
  const trackable = title.kind === 'movie' || title.kind === 'series';

  const children = await db.select({ id: media.id, title: media.title, ordinal: media.ordinal,
    kind: media.kind,
    posterUrl: sql<string | null>`${mediaProviderMetadata.payload}->>'posterUrl'`,
  }).from(media).leftJoin(mediaProviderMetadata, and(
    eq(mediaProviderMetadata.mediaId, media.id),
    eq(mediaProviderMetadata.provider, 'tmdb'),
  )).where(eq(media.parentId, id)).orderBy(asc(media.ordinal), media.id);
  const profile = await activeProfile();
  const [state] = profile ? await db.select().from(interactionState).where(and(
    eq(interactionState.profileId, profile), eq(interactionState.mediaId, id))) : [];
  const [imdbIdentifier] = await db.select({ id: mediaIdentifiers.externalId }).from(mediaIdentifiers)
    .where(and(eq(mediaIdentifiers.mediaId, id), eq(mediaIdentifiers.provider, 'imdb'))).limit(1);
  const selections = profile ? await db.select({ assetType: artworkSelections.assetType,
    sourceUrl: artworkSelections.sourceUrl }).from(artworkSelections).where(and(
      eq(artworkSelections.profileId, profile), eq(artworkSelections.mediaId, id),
    )) : [];
  const selectedPosterUrl = selections.find(selection => selection.assetType === 'poster')?.sourceUrl ?? null;
  const selectedBackdropUrl = selections.find(selection => selection.assetType === 'backdrop')?.sourceUrl ?? null;
  const selectedLogoUrl = selections.find(selection => selection.assetType === 'logo')?.sourceUrl ?? null;
  const fanart = row.fanartPayload ?? {};
  const posterOptionsWithNull: (ArtworkChoice | null)[] = [
    row.posterUrl ? { provider: 'tmdb' as const, sourceUrl: row.posterUrl, label: 'TMDB', attribution: 'TMDB' } : null,
    row.omdbPosterUrl ? { provider: 'omdb' as const, sourceUrl: row.omdbPosterUrl, label: 'OMDb', attribution: 'OMDb' } : null,
    ...(Array.isArray(fanart.posterOptions) ? fanart.posterOptions.flatMap(option => {
      if (!option || typeof option !== 'object') return [];
      const item = option as Record<string, unknown>;
      const sourceUrl = normalizeArtworkSource(typeof item.posterUrl === 'string' ? item.posterUrl : null);
      if (!sourceUrl) return [];
      return [{ provider: 'fanart' as const, sourceUrl, label: typeof item.language === 'string' && item.language ? 'Fanart.tv · ' + item.language : 'Fanart.tv',
        attribution: typeof item.copyright === 'string' ? item.copyright : null }];
    }) : []),
  ];
  const posterOptions = rankProviderFieldObservations('poster', posterOptionsWithNull
    .filter((option): option is ArtworkChoice => option !== null)
    .map(option => ({ provider: option.provider, value: option, attribution: option.attribution }))
  ).map(option => option.value);
  const backdropOptionsWithNull: (ArtworkChoice | null)[] = [
    row.backdropUrl ? { provider: 'tmdb' as const, sourceUrl: row.backdropUrl, label: 'TMDB', attribution: 'TMDB' } : null,
    ...(Array.isArray(fanart.backdropOptions) ? fanart.backdropOptions.flatMap(option => {
      if (!option || typeof option !== 'object') return [];
      const item = option as Record<string, unknown>;
      const sourceUrl = normalizeArtworkSource(typeof item.backdropUrl === 'string' ? item.backdropUrl : null);
      if (!sourceUrl) return [];
      return [{ provider: 'fanart' as const, sourceUrl, label: typeof item.language === 'string' && item.language ? 'Fanart.tv · ' + item.language : 'Fanart.tv',
        attribution: typeof item.copyright === 'string' ? item.copyright : null }];
    }) : []),
  ];
  const backdropOptions = rankProviderFieldObservations('backdrop', backdropOptionsWithNull
    .filter((option): option is ArtworkChoice => option !== null)
    .map(option => ({ provider: option.provider, value: option, attribution: option.attribution }))
  ).map(option => option.value);
  const logoOptionsWithNull: (ArtworkChoice | null)[] = Array.isArray(fanart.logoOptions)
    ? fanart.logoOptions.flatMap(option => {
      if (!option || typeof option !== 'object') return [];
      const item = option as Record<string, unknown>;
      const sourceUrl = normalizeArtworkSource(typeof item.logoUrl === 'string' ? item.logoUrl : null);
      if (!sourceUrl) return [];
      return [{ provider: 'fanart' as const, sourceUrl,
        label: typeof item.language === 'string' && item.language ? 'Fanart.tv · ' + item.language : 'Fanart.tv',
        attribution: typeof item.copyright === 'string' ? item.copyright : null }];
    }) : [];
  const logoOptions = rankProviderFieldObservations('logo', logoOptionsWithNull
    .filter((option): option is ArtworkChoice => option !== null)
    .map(option => ({ provider: option.provider, value: option, attribution: option.attribution }))
  ).map(option => option.value);
  const resolvedPoster = resolveProviderField('poster', posterOptions.map(option => ({
    provider: option.provider, value: option.sourceUrl, attribution: option.attribution,
  })), { userOverride: normalizeArtworkSource(selectedPosterUrl) });
  const resolvedBackdrop = resolveProviderField('backdrop', backdropOptions.map(option => ({
    provider: option.provider, value: option.sourceUrl, attribution: option.attribution,
  })), { userOverride: normalizeArtworkSource(selectedBackdropUrl) });
  const resolvedLogo = resolveProviderField('logo', logoOptions.map(option => ({
    provider: option.provider, value: option.sourceUrl, attribution: option.attribution,
  })), { userOverride: normalizeArtworkSource(selectedLogoUrl) });
  const posterSource = await artwork(id) ?? resolvedPoster?.value ?? title.posterUrl;
  const backdropSource = await artwork(id, true) ?? resolvedBackdrop?.value ?? title.backdropUrl;
  const logoSource = await logoArtwork(id) ?? resolvedLogo?.value;
  const posterFallbacks = artworkFallbackSources('poster', posterOptions.map(option => ({
    provider: option.provider, source: option.sourceUrl,
  })).filter(option => option.source !== resolvedPoster?.value));
  const backdropFallbacks = artworkFallbackSources('backdrop', backdropOptions.map(option => ({
    provider: option.provider, source: option.sourceUrl,
  })).filter(option => option.source !== resolvedBackdrop?.value));
  const logoFallbacks = artworkFallbackSources('logo', logoOptions.map(option => ({
    provider: option.provider, source: option.sourceUrl,
  })).filter(option => option.source !== resolvedLogo?.value));
  const watchmodeAvailability = parseWatchmodeAvailability(row.watchmodePayload);
  const tvmaze = row.tvmazePayload ?? {};
  const nextEpisodeData = tvmaze.nextEpisode && typeof tvmaze.nextEpisode === 'object'
    ? tvmaze.nextEpisode as Record<string, unknown> : null;
  const nextEpisode = nextEpisodeData && typeof nextEpisodeData.name === 'string'
    && typeof nextEpisodeData.airdate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(nextEpisodeData.airdate)
    ? {
      name: nextEpisodeData.name,
      airdate: nextEpisodeData.airdate,
      airtime: typeof nextEpisodeData.airtime === 'string' ? nextEpisodeData.airtime : null,
      season: Number.isSafeInteger(nextEpisodeData.season) ? Number(nextEpisodeData.season) : null,
      number: Number.isSafeInteger(nextEpisodeData.number) ? Number(nextEpisodeData.number) : null,
    } : null;
  const tvmazeId = Number.isSafeInteger(tvmaze.tvmazeId) && Number(tvmaze.tvmazeId) > 0 ? Number(tvmaze.tvmazeId) : null;
  const omdb = row.omdbPayload ?? {};
  const imdbRating = title.imdbRatingSnapshot ?? (typeof omdb.imdbRating === 'number' ? omdb.imdbRating : null);
  const imdbVotes = title.imdbVotesSnapshot ?? (typeof omdb.imdbVotes === 'number' ? omdb.imdbVotes : null);
  const metascore = typeof omdb.metascore === 'number' ? omdb.metascore : null;
  const awards = typeof omdb.awards === 'string' && !/^n\/?a$/i.test(omdb.awards.trim()) ? omdb.awards.trim() : null;
  const [follows, lists] = profile ? await Promise.all([followedCreators(profile), collectionList(profile)]) : [[], []];

  return (
    <main className="cinema-page title-screen">
      <nav aria-label="Title navigation" className="cinema-row">
        <Link href="/discover" className="cinema-text-link">Discover</Link>
        {title.parentId && <Link href={`/catalog/${title.parentId}`} prefetch={false} className="cinema-text-link">Parent title</Link>}
      </nav>
      <Hero title={title.title} label={title.kind} mediaId={id} image={backdropSource} posterImage={posterSource} logoImage={logoSource}
        logoFallbackSources={logoFallbacks}
        posterFallbackSources={posterFallbacks}
        backdropFallbackSources={backdropFallbacks} featured>
        <p>{metadata(title)}</p>{title.overview && <p>{title.overview}</p>}
        <div className="title-scores">
          {imdbRating != null && <span><strong>{imdbRating}</strong> IMDb community</span>}
          {state?.rating != null && <span><strong>{state.rating}</strong> Your rating</span>}
        </div>
        {profile && trackable ? <div className="cinema-row">
          <Link className="cinema-button primary" href={`/quick-add?title=${id}`} prefetch={false}><FiPlus /> Log activity</Link>
          {title.kind === 'series' && state?.viewingStatus === 'paused' && <ActionForm action={saveInteraction}
            label="Resume watching" primary>
            <input type="hidden" name="mediaId" value={id} />
            <input type="hidden" name="viewing" value="started" />
            <input type="hidden" name="feedback" value="off" />
          </ActionForm>}
          <CardActions compact id={id} title={title.title} kind={title.kind} context="library" watched={Boolean(state?.watchCount)}
            saved={Boolean(state?.watchlisted)} revisit={Boolean(state?.wantsToRewatch)} rating={state?.rating}
            ratingUpdatedAt={state?.ratingUpdatedAt} viewingStatus={state?.viewingStatus}
            tasteExcluded={state?.tasteExcluded} snoozedUntil={state?.snoozedUntil}
            featureOptions={titleFeatureFeedbackOptions(title)} />
        </div> : profile ? <p className="cinema-meta">Track the movie or series as a whole; season and episode records are for catalog details.</p>
          : trackable ? <Link className="cinema-button primary" href="/profile" prefetch={false}>Sign in to track this title</Link>
            : <p className="cinema-meta">Sign in to track a movie or series.</p>}
      </Hero>
      <div className="cinema-split"><div className="cinema-stack">
        {profile && trackable && <Panel title="Your activity"><Tracking mediaId={title.id} /></Panel>}
        <div id="similar"><SemanticNeighbors mediaId={title.id} /></div>
      </div>
      <aside className="cinema-stack title-inspector">
        <PanelResizeHandle selector=".cinema-split" property="--inspector-width" storageKey="watchify.title-inspector.width"
          label="Resize title inspector" initialWidth={350} minWidth={260} maxWidth={560} direction={-1} className="inspector-resize-handle" />
        <Panel title="Title details">
          {title.releaseDate && <p>Released {title.releaseDate}</p>}
          {title.language && <p>Language: {title.language}</p>}
          <Link className="cinema-button" href={'/discover?view=radio&seed=' + encodeURIComponent(id)} prefetch={false}>Start Cinema Radio</Link>
        </Panel>
        <FilmDNA title={title} payload={row.tmdbPayload} follows={follows} awards={awards} canFollow={Boolean(profile)} />
        {title.kind === 'series' && nextEpisode && <Panel title="Next episode">
          <h3>{nextEpisode.name}</h3>
          <p>{[
            nextEpisode.season === null ? null : `Season ${nextEpisode.season}`,
            nextEpisode.number === null ? null : `Episode ${nextEpisode.number}`,
            nextEpisode.airdate,
            nextEpisode.airtime ? `${nextEpisode.airtime} (network time)` : null,
          ].filter(Boolean).join(' · ')}</p>
          <p className="cinema-meta">Schedule from <a href="https://www.tvmaze.com/" rel="noreferrer">TVmaze</a>.
            {tvmaze.fetchedAt && typeof tvmaze.fetchedAt === 'string' ? ` Checked ${tvmaze.fetchedAt.slice(0, 10)}.` : ''}
            {' '}<Link href="/diary?view=calendar" prefetch={false}>Open TV schedule</Link>
            {tvmazeId && <> · <a href={`https://www.tvmaze.com/shows/${tvmazeId}`} rel="noreferrer">Series details</a></>}</p>
        </Panel>}
        <Panel title="Ratings and awards">
          <dl className="cinema-metrics">
            {state?.rating !== null && state?.rating !== undefined && <div><dt>Your Watchify rating</dt><dd>{state.rating}/10</dd></div>}
            {state?.tasteExcluded && <div><dt>Cinema DNA</dt><dd>This rating is kept in your archive and excluded from taste learning.</dd></div>}
            {imdbRating !== null && <div><dt>IMDb community</dt><dd>{imdbRating}/10{imdbVotes !== null ? ' · ' + imdbVotes.toLocaleString() + ' votes' : ''}</dd></div>}
            {title.communityRating !== null && title.communityRating !== undefined && <div>
              <dt>{title.communityRatingProvider?.toUpperCase() ?? 'Community'} rating</dt><dd>{title.communityRating}/10
                {title.communityVotes ? ' · ' + title.communityVotes.toLocaleString() + ' votes' : ''}</dd></div>}
            {metascore !== null && <div><dt>Metascore</dt><dd>{metascore}/100</dd></div>}
          </dl>
          {awards && <p>Awards summary from <a href="https://www.omdbapi.com/" rel="noreferrer">OMDb</a>: {awards}</p>}
          {!awards && imdbRating === null && title.communityRating === null && metascore === null &&
            <p>No external rating or awards data is cached for this title.</p>}
        </Panel>
        <Panel title="Where to watch">
          <StreamingAvailability availability={watchmodeAvailability} configured={Boolean(process.env.WATCHMODE_API_KEY)}
            mediaId={id} hasImdbId={/^tt\d{7,10}$/.test(imdbIdentifier?.id ?? '')} canQueue={Boolean(profile)}
            pending={row.watchmodeStatus === 'pending'} />
        </Panel>
        <ArtworkSelector mediaId={id} posters={posterOptions} backdrops={backdropOptions} logos={logoOptions}
          selectedPosterUrl={selectedPosterUrl} selectedBackdropUrl={selectedBackdropUrl} selectedLogoUrl={selectedLogoUrl}
          signedIn={Boolean(profile)} />
        {lists.filter(list => list.collectionType === 'manual').length > 0 && <Panel title="Collect this title"><ActionForm action={changeCollection} label="Add to collection">
          <input type="hidden" name="operation" value="add" /><input type="hidden" name="mediaId" value={id} />
          <label>Collection<select name="id">{lists.filter(list => list.collectionType === 'manual')
            .map(list => <option key={list.id} value={list.id}>{list.name}</option>)}</select></label>
        </ActionForm></Panel>}
      </aside></div>
      {children.length > 0 && (
        <section>
          <h2 className="mb-2 text-xl font-bold">{title.kind === 'series' ? 'Seasons' : 'Episodes'}</h2>
          <ol className="space-y-2">
            {children.map((child) => (
              <li key={child.id}>
                <Link href={`/catalog/${child.id}`} prefetch={false} className="underline">
                  {child.posterUrl && <SafeImage src={child.posterUrl} alt="" width={128} height={72}
                    mediaId={child.id} assetType={child.kind === 'episode' ? 'episode' : 'poster'} />}
                  {child.ordinal === null ? '' : `${child.ordinal}. `}{child.title}
                </Link>
              </li>
            ))}
          </ol>
        </section>
      )}
    </main>
  );
}
