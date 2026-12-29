import { open } from 'node:fs/promises';
import path from 'node:path';
import { artworkContentType } from '@/lib/media/artwork-source';

const MAX_BYTES = Number(process.env.REPRISE_ARTWORK_MAX_BYTES) || 10 * 1024 * 1024;

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const root = process.env.REPRISE_ASSET_DIR;
  const legacy = /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}(?:-backdrop)?\.webp$/i.test(id);
  const cached = /^[\da-f]{64}$/i.test(id);
  if (!root || (!legacy && !cached)) {
    return new Response(null, { status: 404 });
  }
  try {
    const file = await open(path.join(root, id), 'r');
    try {
      const { size } = await file.stat();
      if (size <= 0 || size > MAX_BYTES) return new Response(null, { status: 404 });
      const bytes = await file.readFile();
      const contentType = artworkContentType(bytes);
      if (!contentType || (legacy && contentType !== 'image/webp')) return new Response(null, { status: 404 });
      return new Response(bytes, { headers: {
        'Content-Type': contentType,
        'X-Content-Type-Options': 'nosniff',
        'Cache-Control': cached ? 'public, max-age=31536000, immutable' : 'public, max-age=3600',
      } });
    } finally {
      await file.close();
    }
  } catch {
    return new Response(null, { status: 404 });
  }
}
