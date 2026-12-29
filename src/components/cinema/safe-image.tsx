'use client';

import Image, { type ImageProps } from 'next/image';
import { useState } from 'react';
import { localArtworkDeliveryUrl } from '@/lib/media/artwork-source';

type ImageSource = ImageProps['src'];
type Failure = { source: ImageSource; fallbackIndex: number; exhausted?: boolean };

type SafeImageProps = Omit<ImageProps, 'src' | 'onError'> & {
  src: ImageSource;
  fallbackSrc?: ImageSource;
  fallbackSources?: Array<ImageSource | null | undefined>;
  fallbackLabel?: string;
};

export function SafeImage({
  src,
  fallbackSrc,
  fallbackSources,
  fallbackLabel = 'No artwork available',
  ...imageProps
}: SafeImageProps) {
  const [failure, setFailure] = useState<Failure | null>(null);
  const resolvedSource = typeof src === 'string' ? localArtworkDeliveryUrl(src) : src;
  const fallbackCandidates = [
    ...(fallbackSources ?? []),
    fallbackSrc ?? '/images/poster-fallback.svg',
  ].map(item => typeof item === 'string' ? localArtworkDeliveryUrl(item) : item)
    .filter((item): item is ImageSource => Boolean(item))
    .filter(item => item !== resolvedSource)
    .filter((item, index, list) => list.findIndex(candidate => candidate === item) === index);
  const hasSource = Boolean(resolvedSource);
  const matchingFailure = failure?.source === src ? failure : null;
  const state = matchingFailure?.exhausted ? 'placeholder'
    : matchingFailure ? 'fallback' : hasSource ? 'source' : fallbackCandidates.length ? 'fallback' : 'placeholder';
  const fallbackIndex = matchingFailure?.fallbackIndex ?? 0;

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
    onError={() => {
      if (state === 'source') {
        setFailure({ source: src, fallbackIndex: 0, exhausted: fallbackCandidates.length === 0 });
      } else {
        const nextFallback = fallbackIndex + 1;
        setFailure({ source: src, fallbackIndex: nextFallback, exhausted: nextFallback >= fallbackCandidates.length });
      }
    }}
  />;
}
