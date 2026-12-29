'use client';

import Image, { type ImageProps } from 'next/image';
import { useEffect, useState } from 'react';
import { localArtworkDeliveryUrl } from '@/lib/media/artwork-source';
import { safeImageRetryDelayMs, safeImageRetryLimit, type ArtworkAssetType } from '@/lib/media/artwork-recovery';

type ImageSource = ImageProps['src'];
type Failure = { source: ImageSource; fallbackIndex: number; retryCount: number; retrying?: boolean; retryExhausted?: boolean };

type SafeImageProps = Omit<ImageProps, 'src' | 'onError'> & {
  src: ImageSource;
  fallbackSrc?: ImageSource;
  fallbackSources?: Array<ImageSource | null | undefined>;
  fallbackLabel?: string;
  mediaId?: string | null;
  assetType?: ArtworkAssetType;
  queuePriority?: number;
};

export function SafeImage(props: SafeImageProps) {
  const sourceKey = typeof props.src === 'string' ? props.src : JSON.stringify(props.src);
  return <SafeImageInstance key={`${sourceKey}:${props.mediaId ?? ''}:${props.assetType ?? ''}`} {...props} />;
}

function SafeImageInstance({
  src,
  fallbackSrc,
  fallbackSources,
  fallbackLabel = 'No artwork available',
  mediaId,
  assetType,
  queuePriority,
  ...imageProps
}: SafeImageProps) {
  const [failure, setFailure] = useState<Failure | null>(null);
  const context = { mediaId, assetType, priority: queuePriority };
  const resolvedSource = typeof src === 'string' ? localArtworkDeliveryUrl(src, context) : src;
  const fallbackCandidates = [
    ...(fallbackSources ?? []),
    fallbackSrc ?? '/images/poster-fallback.svg',
  ].map(item => typeof item === 'string' ? localArtworkDeliveryUrl(item, context) : item)
    .filter((item): item is ImageSource => Boolean(item))
    .filter(item => item !== resolvedSource)
    .filter((item, index, list) => list.findIndex(candidate => candidate === item) === index);
  const hasSource = Boolean(resolvedSource);
  const matchingFailure = failure?.source === src ? failure : null;
  const retryCount = matchingFailure?.retryCount ?? 0;
  const state = matchingFailure?.retrying ? 'source'
    : matchingFailure && matchingFailure.fallbackIndex >= fallbackCandidates.length ? 'placeholder'
    : matchingFailure ? 'fallback' : hasSource ? 'source' : fallbackCandidates.length ? 'fallback' : 'placeholder';
  const fallbackIndex = matchingFailure?.fallbackIndex ?? 0;
  const shouldScheduleRetry = Boolean(matchingFailure && !matchingFailure.retrying && !matchingFailure.retryExhausted
    && retryCount < safeImageRetryLimit);

  useEffect(() => {
    if (!shouldScheduleRetry) return;
    const timer = setTimeout(() => setFailure(current => current?.source === src
      ? { ...current, retrying: true } : current), safeImageRetryDelayMs(retryCount));
    return () => clearTimeout(timer);
  }, [shouldScheduleRetry, src, retryCount]);

  if (state === 'placeholder') {
    const style = imageProps.fill
      ? { ...imageProps.style, position: 'absolute' as const, inset: 0, width: '100%', height: '100%' }
      : {
          ...imageProps.style,
          width: imageProps.width ?? imageProps.style?.width,
          height: imageProps.height ?? imageProps.style?.height,
        };
    return <div
      className={`safe-image-placeholder${imageProps.className ? ` ${imageProps.className}` : ''}`}
      role="img"
      aria-label={imageProps.alt || fallbackLabel}
      style={style}
    />;
  }

  const imageSrc = (state === 'fallback' ? fallbackCandidates[fallbackIndex] : resolvedSource) as ImageSource;
  return <Image
    {...imageProps}
    alt={imageProps.alt}
    unoptimized={imageProps.unoptimized ?? true}
    src={imageSrc}
    onLoad={() => {
      if (state === 'source' && matchingFailure?.retrying) setFailure(null);
    }}
    onError={() => {
      if (state === 'source') {
        const nextRetryCount = matchingFailure?.retrying ? retryCount + 1 : retryCount;
        setFailure({
          source: src,
          fallbackIndex: 0,
          retryCount: nextRetryCount,
          retryExhausted: nextRetryCount >= safeImageRetryLimit,
        });
      } else {
        const nextFallback = fallbackIndex + 1;
        setFailure({
          source: src,
          fallbackIndex: nextFallback,
          retryCount,
        });
      }
    }}
  />;
}
