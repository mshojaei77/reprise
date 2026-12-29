const TMDB_HOST = 'image.tmdb.org';
const OMDB_POSTER_HOST = 'm.media-amazon.com';
const TVMAZE_IMAGE_HOST = 'static.tvmaze.com';
const FANART_IMAGE_HOST = 'assets.fanart.tv';
const SAFE_PATH = /^\/[A-Za-z0-9._~!$&'()*+,;=@%/-]+$/;

export type ArtworkDeliveryContext = {
  mediaId?: string | null;
  assetType?: 'poster' | 'backdrop' | 'portrait' | 'logo' | 'story' | 'episode' | 'unknown';
  priority?: number;
  width?: number;
};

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

export function localArtworkDeliveryUrl(source: string | null | undefined, context: ArtworkDeliveryContext = {}): string | null {
  if (!source) return null;
  if (/^\/api\/assets\//.test(source) || /^\/images\/[A-Za-z0-9._/-]+$/.test(source)) return source;
  const upstream = source.startsWith('/api/assets?')
    ? new URL(source, 'http://reprise.local').searchParams.get('url')
    : source;
  const normalized = normalizeArtworkSource(upstream);
  if (!normalized) return null;
  const type = context.assetType ?? 'poster';
  const widths = type === 'portrait' ? [96,192,384] : type === 'backdrop' || type === 'story' ? [640,1280]
    : type === 'episode' ? [320,640] : type === 'logo' ? [256,512] : [160,320,640];
  const width = widths.find(bucket => bucket >= (context.width || 320)) ?? widths[widths.length-1];

  return '/api/assets?' + new URLSearchParams({url:normalized,v:'2',w:String(width),type,p:context.priority === 0 ? '0' : context.priority === 2 ? '2' : '1'});
}

export function artworkVariantSource(source: string, assetType: ArtworkDeliveryContext['assetType'], width?: number): string {
  if (!width) return source;
  const url = new URL(source);
  if (url.hostname === TMDB_HOST) {
    const size = assetType === 'backdrop' || assetType === 'story' ? (width <= 780 ? 'w780' : 'w1280')
      : assetType === 'portrait' ? (width <= 185 ? 'w185' : 'w500')
      : assetType === 'episode' ? (width <= 320 ? 'w300' : 'w780')
      : assetType === 'logo' ? 'w500' : width <= 185 ? 'w185' : width <= 342 ? 'w342' : 'w780';
    url.pathname = url.pathname.replace(/^\/t\/p\/(?:w\d+|original)\//, '/t/p/' + size + '/');
  }
  return url.toString();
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
