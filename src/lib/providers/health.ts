import 'server-only';

import { readFile } from 'node:fs/promises';
import path from 'node:path';

type HealthStatus = 'healthy' | 'degraded' | 'unavailable' | 'not_tested' | 'authentication_required' | 'rate_limited';

type ArtworkState = {
    providers?: Record<string, Record<string, { status?: HealthStatus }>>;
    omdb?: { requests?: number };
    watchmode?: { creditsUsed?: number; quota?: number | null; quotaUsed?: number | null };
    jobs?: Record<string, { source?: string; status?: string; lastError?: string }>;
    assets?: Record<string, { assetTypes?: string[]; fileSize?: number }>;
};

async function readState(root?: string): Promise<ArtworkState> {
  if (!root) return {};
  try { return JSON.parse(await readFile(path.join(root, '.artwork-cache-state.json'), 'utf8')); }
  catch { return {}; }
}

export async function artworkProviderStatus(provider: string) {
  return (await readState(process.env.REPRISE_ASSET_DIR)).providers?.[provider]?.artwork?.status;
}

export async function providerHealthSnapshot() {
  const root = process.env.REPRISE_ASSET_DIR;
  if (!root) return { providers: {}, cacheFiles: 0, cacheBytes: 0, artworkByType: {},
    omdbRequests: 0, dailyLimit: 700, watchmodeCreditsUsed: 0, watchmodeCreditLimit: 2500, failures: {} };
  const state = await readState(root);
  let cacheFiles = 0;
  let cacheBytes = 0;
  const artworkByType: Record<string, number> = {};
  for (const asset of Object.values(state.assets ?? {})) {
    cacheFiles += 1;
    cacheBytes += asset.fileSize ?? 0;
    for (const assetType of new Set(asset.assetTypes ?? [])) artworkByType[assetType] = (artworkByType[assetType] ?? 0) + 1;
  }
  const failures: Record<string, number> = {};
  for (const job of Object.values(state.jobs ?? {})) {
    let upstreamHost = 'unknown';
    try { upstreamHost = new URL(job.source ?? '').hostname; } catch {}
    if (job.status === 'failed') failures[upstreamHost] = (failures[upstreamHost] ?? 0) + 1;
  }
  return {
    providers: state.providers ?? {},
    cacheFiles,
    cacheBytes,
    artworkByType,
    omdbRequests: state.omdb?.requests ?? 0,
    dailyLimit: Math.min(900, Number(process.env.REPRISE_OMDB_DAILY_LIMIT) || 700),
    watchmodeCreditsUsed: state.watchmode?.creditsUsed ?? 0,
    watchmodeCreditLimit: Number.isFinite(Number(process.env.REPRISE_WATCHMODE_MONTHLY_CREDIT_LIMIT))
      ? Math.min(2500, Math.max(0, Number(process.env.REPRISE_WATCHMODE_MONTHLY_CREDIT_LIMIT))) : 2500,
    failures,
  };
}
