const TMDB_HOST = 'image.tmdb.org';
const OMDB_POSTER_HOST = 'm.media-amazon.com';
const TVMAZE_IMAGE_HOST = 'static.tvmaze.com';
const FANART_IMAGE_HOST = 'assets.fanart.tv';
const SAFE_PATH = /^\/[A-Za-z0-9._~!$&'()*+,;=@%/-]+$/;

export function normalizeArtworkSource(source: string | null | undefined): string | null {
  if (!source || source.length > 2048) return null;
  let url: URL;
  try { url = new URL(source); } catch { return null; }
  if (url.protocol !== 'https:' || url.username || url.password || url.port || url.search || url.hash) return null;
  if (!SAFE_PATH.test(url.pathname) || url.pathname.split('/').some(part => part === '.' || part === '..')) return null;

  const tmdb = url.hostname === TMDB_HOST && /^\/t\/p\/(?:w\d+|original)\/[A-Za-z0-9._~!$&'()*+,;=@%-]+\.(?:jpe?g|png|webp)$/i.test(url.pathname);
  const omdb = url.hostname === OMDB_POSTER_HOST && /^\/images\/[A-Za-z0-9._~!$&'()*+,;=@%-/]+\.(?:jpe?g|png|webp)$/i.test(url.pathname);
  const tvmaze = url.hostname === TVMAZE_IMAGE_HOST && /^\/uploads\/images\/[A-Za-z0-9._~!$&'()*+,;=@%-/]+\.(?:jpe?g|png|webp)$/i.test(url.pathname);
  const fanart = url.hostname === FANART_IMAGE_HOST && /^\/(?:fanart|preview|bigpreview)\/[A-Za-z0-9._~!$&'()*+,;=@%-/]+\.(?:jpe?g|png|webp)$/i.test(url.pathname);
  return tmdb || omdb || tvmaze || fanart ? url.toString() : null;
}

export function localArtworkDeliveryUrl(source: string | null | undefined): string | null {
  if (!source) return null;
  if (/^\/api\/assets(?:\/|\?)/.test(source) || /^\/images\/[A-Za-z0-9._/-]+$/.test(source)) return source;
  const normalized = normalizeArtworkSource(source);
  return normalized ? `/api/assets?url=${encodeURIComponent(normalized)}` : null;
}

export function artworkContentType(bytes: Uint8Array): 'image/jpeg' | 'image/png' | 'image/webp' | null {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg';
  if (bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47
    && bytes[4] === 0x0d && bytes[5] === 0x0a && bytes[6] === 0x1a && bytes[7] === 0x0a) return 'image/png';
  if (bytes.length >= 12 && ascii(bytes, 0, 'RIFF') && ascii(bytes, 8, 'WEBP')) return 'image/webp';
  return null;
}

function ascii(bytes: Uint8Array, offset: number, value: string) {
  return [...value].every((character, index) => bytes[offset + index] === character.charCodeAt(0));
}
