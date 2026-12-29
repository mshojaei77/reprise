import { open } from 'node:fs/promises';
import path from 'node:path';
import { artworkCacheKey } from '@/lib/media/artwork-cache-key';
import { artworkContentType, normalizeArtworkSource } from '@/lib/media/artwork-source';

const MAX_BYTES = Number(process.env.REPRISE_ARTWORK_MAX_BYTES) || 10 * 1024 * 1024;

export async function GET(request: Request) {
  const root = process.env.REPRISE_ASSET_DIR;
  const source = normalizeArtworkSource(new URL(request.url).searchParams.get('url'));
  if (!root || !source) return new Response(null, { status: 404 });
  const key = artworkCacheKey(source);
  try {
    const file = await open(path.join(root, key), 'r');
    try {
      const { size } = await file.stat();
      if (size <= 0 || size > MAX_BYTES) return new Response(null, { status: 404 });
      const bytes = await file.readFile();
      const type = artworkContentType(bytes);
      if (!type) return new Response(null, { status: 404 });
      const etag = `"${key}"`;
      if (request.headers.get('if-none-match') === etag) return new Response(null, { status: 304 });
      return new Response(bytes, { headers: {
        'Content-Type': type,
        'Content-Length': String(bytes.length),
        'X-Content-Type-Options': 'nosniff',
        'Cache-Control': 'public, max-age=31536000, immutable',
        ETag: etag,
      } });
    } finally { await file.close(); }
  } catch {
    return new Response(null, { status: 404, headers: { 'Cache-Control': 'no-store' } });
  }
}
