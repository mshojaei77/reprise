import { open } from 'node:fs/promises';
import path from 'node:path';
import { artworkCacheKey } from '@/lib/media/artwork-cache-key';
import { artworkContentType, normalizeArtworkSource } from '@/lib/media/artwork-source';
import { enqueueArtworkJob } from '@/lib/media/artwork-queue';

const MAX_BYTES = Number(process.env.REPRISE_ARTWORK_MAX_BYTES) || 10 * 1024 * 1024;

export async function GET(request: Request) {
  const root = process.env.REPRISE_ASSET_DIR;
  const url = new URL(request.url);
  const source = normalizeArtworkSource(url.searchParams.get('url'));
  if (!root || !source) return new Response(null, { status: 404 });
  const mediaId = url.searchParams.get('mediaId');
  const assetType = url.searchParams.get('type') ?? 'unknown';
  const priorityValue = url.searchParams.get('priority');
  const priority = priorityValue === null ? Number.NaN : Number(priorityValue);
  const queueMissing = async (sourceMissing = false) => {
    const queued = await enqueueArtworkJob({
      source,
      mediaId,
      assetType,
      priority: Number.isFinite(priority) ? priority : mediaId ? 5 : 10,
      sourceMissing,
    }).catch(() => ({ queued: false, state: 'not_requested' as const }));
    return new Response(null, { status: 404, headers: {
      'Cache-Control': 'no-store',
      'X-Artwork-State': queued.state,
    } });
  };
  const key = artworkCacheKey(source);
  try {
    const file = await open(path.join(root, key), 'r');
    try {
      const { size } = await file.stat();
      if (size <= 0 || size > MAX_BYTES) return queueMissing(true);
      const bytes = await file.readFile();
      const type = artworkContentType(bytes);
      if (!type) return queueMissing(true);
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
    return queueMissing(true);
  }
}
