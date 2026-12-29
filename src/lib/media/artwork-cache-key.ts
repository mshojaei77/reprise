import { createHash } from 'node:crypto';
import { normalizeArtworkSource } from './artwork-source';

export function artworkCacheKey(source: string): string {
  const normalized = normalizeArtworkSource(source);
  if (!normalized) throw new Error('Unsupported artwork source.');
  return createHash('sha256').update(normalized).digest('hex');
}
