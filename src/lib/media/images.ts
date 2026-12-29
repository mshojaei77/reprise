export type TmdbImageSize = 'w45' | 'w92' | 'w154' | 'w185' | 'w300' | 'w342' | 'w500' | 'w780' | 'w1280' | 'original';

const SUPPORTED_SIZES = new Set<TmdbImageSize>([
  'w45', 'w92', 'w154', 'w185', 'w300', 'w342', 'w500', 'w780', 'w1280', 'original',
]);

const INVALID_IMAGE_VALUES = /^(?:n\/a|null|undefined)$/i;

export function tmdbImageUrl(
  path: string | null | undefined,
  size: TmdbImageSize = 'w500',
  baseUrl = process.env.TMDB_IMAGE_BASE_URL || 'https://image.tmdb.org/t/p',
): string | null {
  const value = path?.trim();
  if (!value || INVALID_IMAGE_VALUES.test(value)) return null;
  if (/^https?:\/\//i.test(value)) return value;
  if (!SUPPORTED_SIZES.has(size)) throw new Error('Unsupported TMDB image size.');

  const normalizedPath = value.startsWith('/') ? value : `/${value}`;
  if (!/^\/[A-Za-z0-9._-]+$/.test(normalizedPath) || normalizedPath.includes('..')) return null;

  let base: URL;
  try {
    base = new URL(baseUrl);
  } catch {
    throw new Error('TMDB image base URL must be an absolute URL.');
  }
  if (!['http:', 'https:'].includes(base.protocol) || base.username || base.password || base.search || base.hash) {
    throw new Error('TMDB image base URL must be a plain HTTP(S) URL.');
  }
  base.pathname = `${base.pathname.replace(/\/+$/, '')}/${size}${normalizedPath}`;
  return base.toString();
}

export function omdbPosterUrl(poster: string | null | undefined): string | null {
  const value = poster?.trim();
  return value && !INVALID_IMAGE_VALUES.test(value) ? value : null;
}

export const tmdbPosterUrl = (path: string | null | undefined) => tmdbImageUrl(path, 'w500');
export const tmdbBackdropUrl = (path: string | null | undefined) => tmdbImageUrl(path, 'w1280');
export const tmdbProfileUrl = (path: string | null | undefined) => tmdbImageUrl(path, 'w185');
