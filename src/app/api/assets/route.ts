import { artworkVariantSource, type ArtworkDeliveryContext, normalizeArtworkSource } from '@/lib/media/artwork-source';
import { artworkDeliveryFailure, deliver } from '@/lib/media/demand-cache';
import { enqueueArtworkJob } from '@/lib/media/artwork-queue';

export async function GET(request: Request) {
  const started = performance.now();
  const url = new URL(request.url);
  const source = normalizeArtworkSource(url.searchParams.get('url'));
  if (!process.env.REPRISE_ASSET_DIR || !source) return new Response(null,{status:404});
  const width = Number(url.searchParams.get('w')) || 1280;
  if (![96,160,192,256,320,384,512,640,1280].includes(width)) return new Response(null,{status:400});
  const priority = request.headers.get('x-watchify-maintenance') === 'repair' ? 4 :
    url.searchParams.get('p') === '0' ? 0 : url.searchParams.get('p') === '2' ? 2 : 1;
  const variant = artworkVariantSource(source,url.searchParams.get('type') as ArtworkDeliveryContext['assetType'],width);
  const result = await deliver(variant,source,width,priority);
  if (!result) {
    if (priority < 3) void enqueueArtworkJob({source:variant,priority,sourceMissing:true}).catch(()=>{});
    const failure = artworkDeliveryFailure(variant,width);
    const headers = new Headers({'Cache-Control':'no-store'});
    if (failure?.retryAfter) headers.set('Retry-After',String(failure.retryAfter));
    if (failure) headers.set('X-Artwork-Failure',failure.code);
    return new Response(null,{status:failure?.status ?? 503,headers});
  }
  const elapsed = (performance.now()-started).toFixed(1);
  const etag = '"'+result.digest+'"';
  const ttl = Math.max(0,Math.floor((result.expires-Date.now())/1000));
  const headers = new Headers({
    'Content-Type':result.type,'X-Content-Type-Options':'nosniff',
    'Cache-Control':'private, max-age='+Math.min(ttl,86400)+', must-revalidate',
    'Server-Timing':'artwork;dur='+elapsed, ETag:etag,
  });
  if (request.headers.get('if-none-match')?.split(',').some(tag=>tag.trim()===etag)) return new Response(null,{status:304,headers});
  headers.set('Content-Length',String(result.bytes.length));
  return new Response(new Uint8Array(result.bytes),{headers});
}
