import { activeProfile } from '@/lib/local-session';
import { requestRecommendationRefresh } from '@/lib/cinema/discovery';
import { runRatingImportCli } from '@/lib/imdb/run-import-cli';
import type { ImportMode } from '@/lib/imdb/reconciliation';

export const runtime = 'nodejs';

export async function POST(request: Request) {
  const profile = await activeProfile();
  if (!profile) return Response.json({ error: 'Sign in to apply an IMDb ratings import.' }, { status: 401 });

  try {
    const form = await request.formData();
    const file = form.get('file');
    const mode = form.get('mode');
    const operationId = form.get('operationId');
    const stateFingerprint = form.get('stateFingerprint');
    const confirmComplete = form.get('confirmComplete') === 'true';
    if (!(file instanceof File) || file.size < 1 || file.size > 25_000_000) {
      return Response.json({ error: 'Choose the same non-empty IMDb CSV up to 25 MB that you reviewed.' }, { status: 400 });
    }
    if (mode !== 'complete' && mode !== 'partial') {
      return Response.json({ error: 'Choose a complete or partial snapshot.' }, { status: 400 });
    }
    if (typeof operationId !== 'string' ||
        !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(operationId)) {
      return Response.json({ error: 'Review a fresh import preview before applying it.' }, { status: 400 });
    }
    if (typeof stateFingerprint !== 'string' || !/^[a-f0-9]{64}$/i.test(stateFingerprint)) {
      return Response.json({ error: 'Review a fresh import preview before applying it.' }, { status: 400 });
    }
    if (mode === 'complete' && !confirmComplete) {
      return Response.json({ error: 'Confirm the reviewed complete snapshot before applying removals.' }, { status: 400 });
    }
    const csv = await file.text();
    const cliPreview = await runRatingImportCli({
      profileId: profile, csv, mode: mode as ImportMode,
      action: 'preview', operationId,
    });
    if (cliPreview.snapshotStatus === 'already applied') {
      requestRecommendationRefresh(profile);
      return Response.json({
        operationId, snapshotStatus: cliPreview.snapshotStatus,
        ratingsApplied: Number(cliPreview.summary.ratingsApplied ?? 0),
      }, { headers: { 'Cache-Control': 'no-store' } });
    }
    if (cliPreview.snapshotStatus !== 'previewed' || cliPreview.summary.planHash !== stateFingerprint) {
      return Response.json({ error: 'Ratings or IMDb identities changed after this preview. Review the same file again before applying.' },
        { status: 409, headers: { 'Cache-Control': 'no-store' } });
    }
    if (Number(cliPreview.summary.identityConflicts ?? 0) > 0) {
      return Response.json({ error: 'This snapshot contains conflicting IMDb identities and cannot be applied safely.' },
        { status: 409, headers: { 'Cache-Control': 'no-store' } });
    }
    const result = await runRatingImportCli({
      profileId: profile, csv, mode: mode as ImportMode,
      action: 'apply', operationId,
    });
    if (result.snapshotStatus !== 'applied' && result.snapshotStatus !== 'already applied') {
      return Response.json({ error: 'This import did not apply. Review a fresh preview and resolve any identity conflicts.' },
        { status: 409, headers: { 'Cache-Control': 'no-store' } });
    }
    if (result.snapshotStatus === 'applied') requestRecommendationRefresh(profile);
    return Response.json({
      operationId: result.operationId,
      snapshotStatus: result.snapshotStatus,
      ratingsApplied: Number(result.summary.ratingsApplied ?? 0),
      reconciliation: result.summary,
    }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    const message = error instanceof Error ? error.message : '';
    const stale = message.includes('changed since this preview') || message.includes('identity mappings changed');
    return Response.json({ error: stale
      ? 'Ratings or IMDb identities changed after this preview. Review the same file again before applying.'
      : 'The IMDb import could not be applied. Review a fresh preview and try again.' },
    { status: stale ? 409 : 400, headers: { 'Cache-Control': 'no-store' } });
  }
}
