import { stat } from 'node:fs/promises';
import path from 'node:path';
import { SafeImage } from '@/components/cinema/safe-image';

export async function Poster({ mediaId, providerUrl, fallbackUrls }: {
  mediaId: string; providerUrl?: string | null; fallbackUrls?: Array<string | null | undefined>;
}) {
  const root = process.env.REPRISE_ASSET_DIR;
  const isExplicitDeliveryUrl = providerUrl?.startsWith('/api/assets/') || providerUrl?.startsWith('/api/assets?');
  if (providerUrl && isExplicitDeliveryUrl) {
    return <SafeImage alt="" src={providerUrl} mediaId={mediaId} assetType="poster" queuePriority={0}
      fallbackSources={fallbackUrls} width={240} height={360} unoptimized className="h-auto rounded" />;
  }
  if (!root) return providerUrl ? <SafeImage alt="" src={providerUrl} mediaId={mediaId} assetType="poster" queuePriority={0}
    fallbackSources={fallbackUrls} width={240} height={360} unoptimized className="h-auto rounded" /> : null;
  const filename = `${mediaId}.webp`;
  try {
    const asset = await stat(path.join(root, filename));
    if (!asset.isFile() || asset.size > 5 * 1024 * 1024) return null;
  } catch {
    return providerUrl ? <SafeImage alt="" src={providerUrl} mediaId={mediaId} assetType="poster" queuePriority={0}
      fallbackSources={fallbackUrls} width={240} height={360} unoptimized className="h-auto rounded" /> : null;
  }
  return (
    <SafeImage
      src={`/api/assets/${filename}`}
      mediaId={mediaId}
      assetType="poster"
      queuePriority={0}
      alt=""
      width={240}
      height={360}
      unoptimized
      className="h-auto rounded"
    />
  );
}
