import Link from 'next/link';
import type { ReactNode } from 'react';
import { FiStar } from 'react-icons/fi';
import { artwork, type Params, type State, type Title } from '@/lib/cinema/catalog';
import { artworkFallbackSources } from '@/lib/providers/resolve-field';
import { CardActions, type CardContext } from './card-actions';
import { SafeImage } from './safe-image';
import { titleFeatureFeedbackOptions } from '@/lib/cinema/feature-feedback';

export function Hero({ title, label, children, image, posterImage, logoImage, posterFallbackSources = [], backdropFallbackSources = [], logoFallbackSources = [], featured = false, id, mediaId, navigation, className = '', heading: Heading = 'h1' }: {
  title: string; label?: string; children?: ReactNode; image?: string | null; posterImage?: string | null;
  logoImage?: string | null; posterFallbackSources?: Array<string | null | undefined>;
  backdropFallbackSources?: Array<string | null | undefined>; logoFallbackSources?: Array<string | null | undefined>;
  featured?: boolean; id?: string; mediaId?: string | null;
  navigation?: ReactNode;
  className?: string;
  heading?: 'h1' | 'h2';
}) {
  return <section id={id} className={`cinema-hero${featured ? ' featured' : ''}${posterImage ? ' with-poster' : ''}${className ? ' ' + className : ''}`}>
    {image && <SafeImage alt="" src={image} mediaId={mediaId} assetType="backdrop" queuePriority={featured ? 0 : 5}
      fallbackSources={backdropFallbackSources}
      fallbackSrc="/images/backdrop-fallback.svg" fill preload={featured} unoptimized sizes="(max-width: 780px) 100vw, 80vw" />}
    {logoImage && <span className="hero-logo">
      <SafeImage alt={`${title} logo`} src={logoImage} mediaId={mediaId} assetType="logo" queuePriority={featured ? 0 : 5}
        fallbackSources={logoFallbackSources} width={280} height={96} unoptimized />
    </span>}
    {posterImage && <span className="hero-poster">
      <SafeImage alt="" src={posterImage} mediaId={mediaId} assetType="poster" queuePriority={featured ? 0 : 5}
        fallbackSources={posterFallbackSources}
        fill unoptimized sizes="(max-width: 780px) 32vw, 180px" priority={featured} />
    </span>}
    {navigation}
    <div className="hero-copy">{label && <span className="eyebrow">✦ {label}</span>}
      <Heading className="hero-title">{title}</Heading>{children}
    </div>
  </section>;
}

export function Panel({ title, children }: { title: string; children: ReactNode }) {
  return <section className="cinema-panel"><h2>{title}</h2>{children}</section>;
}

export function Empty({ children }: { children: ReactNode }) {
  return <div className="cinema-empty">{children}</div>;
}

export function metadata(title: Title) {
  const year = title.releaseDate?.slice(0, 4) ?? title.releaseYear;
  const type = mediaTypeLabel(title);
  return [year, type,
    title.runtimeMinutes && `${title.runtimeMinutes} min`, ...(title.genres ?? []).slice(0, 2)].filter(Boolean).join(' · ');
}

export function mediaTypeLabel(title: Pick<Title, 'kind'>) {
  return title.kind === 'movie' ? 'Movie' : title.kind === 'series' ? 'TV Series'
    : title.kind === 'episode' ? 'TV Episode' : 'TV Season';
}

export function RatingBadge({ title, state, prominent = false }: {
  title: Title;
  state?: State | null;
  prominent?: boolean;
}) {
  const personal = state?.rating !== null && state?.rating !== undefined;
  const value = personal ? state.rating : title.communityRating;
  if (value === null || value === undefined || !Number.isFinite(value) || value <= 0) return null;
  const provider = title.communityRatingProvider?.toLocaleUpperCase('en-US') || 'Community';
  const label = personal ? `Your rating: ${value} out of 10` : `${provider} rating: ${value.toFixed(1)} out of 10`;
  return <span className={`rating-badge${prominent ? ' prominent-rating-badge' : ''}`}
    title={label} aria-label={label}><FiStar aria-hidden="true" /> {value.toFixed(1)}</span>;
}

export function status(state?: State | null) {
  if (!state) return '';
  return [state.favorite && 'Loved', state.liked && 'Liked', state.rewatchCount > 0 ? 'Rewatched' : state.watchCount > 0 && 'Watched',
    state.watchlisted && 'Watchlist', state.wantsToRewatch && 'Would rewatch', state.wouldRecommend && 'Would recommend',
    state.rating !== null && `${state.rating}/10`].filter(Boolean).join(' · ');
}

export type Card = {
  title: Title; description?: string; reason?: string; href?: string; state?: State | null;
  showFeedback?: boolean; context?: CardContext; exposureSurface?: string; recommendationSource?: string;
  generatedCollectionId?: string; generatedCollectionType?: 'smart' | 'mix';
};

export async function MediaCard({ title, description, reason, href, state, showFeedback = true, context,
  exposureSurface, recommendationSource = 'personalized', generatedCollectionId, generatedCollectionType,
  position = 0, wide = false }: Card & { wide?: boolean; position?: number }) {
  const image = (wide ? await artwork(title.id, true) : null) ?? await artwork(title.id);
  const providerImage = wide ? title.backdropUrl : title.posterUrl ?? title.backdropUrl;
  const imageIsPosterFallback = wide && !image && !title.backdropUrl && Boolean(title.posterUrl);
  const year = title.releaseDate?.slice(0, 4) ?? title.releaseYear;
  const type = mediaTypeLabel(title);
  const source = image ?? providerImage;
  const actionContext = context ?? (state ? 'library' : 'discovery');
  const content = <>
    <Link className={`cinema-card-artwork${imageIsPosterFallback ? ' poster-fallback' : ''}`}
      href={href ?? `/catalog/${title.id}`} prefetch={false}
      aria-label={`View ${title.title}${year ? ` (${year})` : ''}`}>
      {source ? <SafeImage alt="" src={source} mediaId={title.id} assetType={wide && title.backdropUrl ? 'backdrop' : 'poster'}
        queuePriority={wide ? 6 : 1}
        fallbackSources={wide ? artworkFallbackSources('backdrop', [{ provider: 'fanart', source: title.fanartBackdropUrl }])
          : artworkFallbackSources('poster', [{ provider: 'omdb', source: title.omdbPosterUrl }, { provider: 'fanart', source: title.fanartPosterUrl }])}
        fallbackSrc={wide ? '/images/backdrop-fallback.svg' : undefined}
        fill unoptimized sizes="(max-width: 460px) 45vw, 190px" />
        : <span className="placeholder-still" aria-hidden="true" />}
      <RatingBadge title={title} state={state} />
    </Link>
    <div className="cinema-card-copy">
      <h3><Link href={href ?? `/catalog/${title.id}`} prefetch={false} title={title.title}>{title.title}</Link></h3>
      <span className="cinema-meta">{[year, type].filter(Boolean).join(' · ')}</span>
      {description && <p className="recommendation-reason">{description}</p>}
    </div>
  </>;
  return <article className={`cinema-card poster-card${wide ? ' landscape' : ' portrait'}`} data-tone={title.id.charCodeAt(0) % 4}>
    {showFeedback ? <CardActions id={title.id} title={title.title} context={actionContext}
      watched={Boolean(state?.watchCount)} saved={Boolean(state?.watchlisted)} revisit={Boolean(state?.wantsToRewatch)}
      rating={state?.rating} tasteExcluded={state?.tasteExcluded} snoozedUntil={state?.snoozedUntil}
      featureOptions={titleFeatureFeedbackOptions(title)}
      exposureSurface={exposureSurface ?? (actionContext === 'library' || actionContext === 'watchlist' ? undefined : 'discovery')}
      recommendationSource={recommendationSource} generatedCollectionId={generatedCollectionId}
      generatedCollectionType={generatedCollectionType} position={position}
      reason={reason ?? description}>{content}</CardActions> : content}
  </article>;
}

export function Shelf({ title, items, caption, empty, wide = false }: {
  title: string; items: Card[]; caption?: string; empty?: string; wide?: boolean;
}) {
  const exposureSurface = `shelf_${title.toLocaleLowerCase('en-US').replace(/[^a-z0-9]+/g, '_').slice(0, 60)}`;
  return <section><div className="section-head"><h2>{title}</h2>{caption && <p>{caption}</p>}</div>
    {items.length ? <div className={`cinema-shelf${wide ? ' wide-shelf' : ''}`}>{items.map((item, position) =>
      <MediaCard key={item.title.id} {...item} exposureSurface={item.exposureSurface ?? exposureSurface} position={position} wide={wide} />)}</div>
      : empty && <Empty><p>{empty}</p></Empty>}
  </section>;
}

export function Bars({ items, empty, maxValue }: { items: [string, number][]; empty?: string; maxValue?: number }) {
  const max = Math.max(maxValue ?? 1, ...items.map(([, count]) => count));
  return items.length ? <ul className="cinema-bars">{items.map(([label, count]) => <li key={label}>
    <span>{label}</span><span className="cinema-bar-track" role="meter" aria-label={label}
      aria-valuemin={0} aria-valuemax={max} aria-valuenow={count}>
      <span className="cinema-bar-fill" style={{ width: `${Math.min(100, count / max * 100)}%` }} />
    </span><strong>{count}</strong>
  </li>)}</ul> : <p>{empty ?? 'Not enough data yet.'}</p>;
}

export function Metrics({ items }: { items: [string, number | string][] }) {
  return <dl className="cinema-metrics">{items.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>;
}

export function hrefWith(path: string, params: Params, changes: Record<string, string>) {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries({ ...params, ...changes })) {
    if (typeof value === 'string' && value) search.set(key, value);
  }
  return search.size ? `${path}?${search}` : path;
}

export function Pagination({ path, params, page, more }: { path: string; params: Params; page: number; more: boolean }) {
  return (page > 1 || more) && <nav aria-label="Pagination" className="cinema-row">
    {page > 1 && <Link className="cinema-button" href={hrefWith(path, params, { page: String(page - 1) })}
      prefetch={false}>Previous page</Link>}
    <span className="cinema-meta">Page {page}</span>
    {more && <Link className="cinema-button" href={hrefWith(path, params, { page: String(page + 1) })}
      prefetch={false}>Next page</Link>}
  </nav>;
}
