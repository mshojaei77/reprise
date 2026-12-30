import { randomUUID } from 'node:crypto';
import { and, eq, inArray } from 'drizzle-orm';
import { activeProfile } from '@/lib/local-session';
import { getDatabase } from '@/lib/db/connection';
import { interactionState, media, mediaIdentifiers, ratingImportSourceState } from '@/lib/db/schema';
import { validateImdbCsv } from '@/lib/imdb/csv';
import { planRatingReconciliation, type ImportMode } from '@/lib/imdb/reconciliation';
import { ratingImportStateFingerprint } from '@/lib/imdb/state-fingerprint';

export const runtime = 'nodejs';

type IdentityMatch = {
  row: ReturnType<typeof validateImdbCsv>['rows'][number];
  canonicalTitleId: string | null;
  conflict: boolean;
  reason: string | null;
};

export async function POST(request: Request) {
  const profile = await activeProfile();
  if (!profile) return Response.json({ error: 'Sign in to preview a personal IMDb import.' }, { status: 401 });
  const db = getDatabase();
  if (!db) return Response.json({ error: 'The local database is unavailable.' }, { status: 503 });

  try {
    const form = await request.formData();
    const file = form.get('file');
    const mode = form.get('mode');
    if (!(file instanceof File) || file.size < 1 || file.size > 25_000_000) {
      return Response.json({ error: 'Choose a non-empty IMDb CSV up to 25 MB.' }, { status: 400 });
    }
    if (mode !== 'complete' && mode !== 'partial') {
      return Response.json({ error: 'Choose a complete or partial snapshot.' }, { status: 400 });
    }
    const csv = await file.text();
    const parsed = validateImdbCsv(csv);
    const externalIds = parsed.rows.map(row => row.imdbId);
    const years = [...new Set(parsed.rows.flatMap(row => row.year === null ? [] : [row.year]))];
    const identityRows = [] as Array<{ mediaId: string; externalId: string }>;
    for (let offset = 0; offset < externalIds.length; offset += 1000) {
      identityRows.push(...await db.select({ mediaId: mediaIdentifiers.mediaId, externalId: mediaIdentifiers.externalId })
        .from(mediaIdentifiers).where(and(
          eq(mediaIdentifiers.provider, 'imdb'),
          inArray(mediaIdentifiers.externalId, externalIds.slice(offset, offset + 1000)),
        )));
    }
    const identifiedByExternalId = new Map<string, Array<{ mediaId: string; kind: string }>>();
    const identifiedMediaIds = [...new Set(identityRows.map(row => row.mediaId))];
    const identifiedMedia = identifiedMediaIds.length
      ? await db.select({ id: media.id, kind: media.kind }).from(media).where(inArray(media.id, identifiedMediaIds)) : [];
    const kindById = new Map(identifiedMedia.map(item => [item.id, item.kind]));
    for (const row of identityRows) {
      identifiedByExternalId.set(row.externalId, [
        ...(identifiedByExternalId.get(row.externalId) ?? []),
        { mediaId: row.mediaId, kind: kindById.get(row.mediaId) ?? '' },
      ]);
    }

    const candidates = years.length ? await db.select({
      id: media.id, kind: media.kind, title: media.title, originalTitle: media.originalTitle,
      releaseYear: media.releaseYear, sourceType: media.sourceType,
    }).from(media).where(and(inArray(media.kind, ['movie', 'series', 'episode']), inArray(media.releaseYear, years))) : [];
    const candidateIds = candidates.map(item => item.id);
    const candidateIdentifiers = [] as Array<{ mediaId: string; externalId: string }>;
    for (let offset = 0; offset < candidateIds.length; offset += 1000) {
      candidateIdentifiers.push(...await db.select({ mediaId: mediaIdentifiers.mediaId, externalId: mediaIdentifiers.externalId })
        .from(mediaIdentifiers).where(and(
          eq(mediaIdentifiers.provider, 'imdb'),
          inArray(mediaIdentifiers.mediaId, candidateIds.slice(offset, offset + 1000)),
        )));
    }
    const hasOtherImdbId = new Set(candidateIdentifiers.map(item => item.mediaId));
    const candidateByYear = new Map<number, typeof candidates>();
    for (const item of candidates) candidateByYear.set(item.releaseYear!, [
      ...(candidateByYear.get(item.releaseYear!) ?? []), item,
    ]);

    const matches: IdentityMatch[] = parsed.rows.map(row => {
      const existing = identifiedByExternalId.get(row.imdbId) ?? [];
      if (existing.length > 1 || (existing[0] && existing[0].kind !== row.mediaKind)) {
        return { row, canonicalTitleId: existing[0]?.mediaId ?? null, conflict: true, reason: 'Identity or media format conflicts.' };
      }
      if (existing[0]) return { row, canonicalTitleId: existing[0].mediaId, conflict: false, reason: null };
      if (row.year === null) return { row, canonicalTitleId: null, conflict: false, reason: 'No exact IMDb identity or year for a safe title match.' };
      const title = row.title.trim().toLocaleLowerCase('en-US');
      const originalTitle = row.originalTitle?.trim().toLocaleLowerCase('en-US');
      const exact = (candidateByYear.get(row.year) ?? []).filter(candidate => candidate.kind === row.mediaKind &&
        (candidate.title.toLocaleLowerCase('en-US') === title ||
          (originalTitle && candidate.originalTitle?.toLocaleLowerCase('en-US') === originalTitle)));
      if (exact.length > 1) return { row, canonicalTitleId: null, conflict: true, reason: 'More than one exact title/year match.' };
      const candidate = exact[0];
      if (candidate && (hasOtherImdbId.has(candidate.id) ||
          (candidate.sourceType && candidate.sourceType !== row.sourceType))) {
        return { row, canonicalTitleId: candidate.id, conflict: true, reason: 'Existing IMDb identity or source type differs.' };
      }
      return { row, canonicalTitleId: candidate?.id ?? null, conflict: false,
        reason: candidate ? null : 'No exact catalog match; the import can create a new title record.' };
    });
    const matchCounts = new Map<string, number>();
    for (const item of matches) if (item.canonicalTitleId && !item.conflict) {
      matchCounts.set(item.canonicalTitleId, (matchCounts.get(item.canonicalTitleId) ?? 0) + 1);
    }
    for (const item of matches) if (item.canonicalTitleId && (matchCounts.get(item.canonicalTitleId) ?? 0) > 1) {
      item.conflict = true;
      item.reason = 'Multiple IMDb rows resolve to one catalog title.';
    }

    const [previousSource, current] = await Promise.all([
      db.select({ titleId: ratingImportSourceState.canonicalTitleId,
        rating: ratingImportSourceState.personalRating, externalTitleId: ratingImportSourceState.externalTitleId,
        sourceHash: ratingImportSourceState.sourceHash })
        .from(ratingImportSourceState).where(and(
          eq(ratingImportSourceState.profileId, profile), eq(ratingImportSourceState.provider, 'imdb'),
          eq(ratingImportSourceState.sourceAccount, 'default'),
        )),
      db.select({ titleId: interactionState.mediaId, rating: interactionState.rating,
        source: interactionState.ratingSource, ratingRevision: interactionState.ratingRevision,
        viewingStatus: interactionState.viewingStatus }).from(interactionState)
        .where(eq(interactionState.profileId, profile)),
    ]);
    const incoming = matches.flatMap(item => item.conflict ? [] : [{
      titleId: item.canonicalTitleId ?? `new:${item.row.imdbId}`,
      rating: item.row.personalRating,
      externalTitleId: item.row.imdbId,
    }]);
    const plan = planRatingReconciliation({
      mode: mode as ImportMode,
      identityComplete: matches.every(item => !item.conflict),
      scopeSource: 'imdb-import:default',
      previousSource, current, incoming,
    });
    const mediaIds = [...new Set([...previousSource.map(item => item.titleId),
      ...current.map(item => item.titleId), ...matches.flatMap(item => item.canonicalTitleId ? [item.canonicalTitleId] : [])])];
    const titles = [] as Array<{ id: string; title: string; releaseYear: number | null; kind: string }>;
    for (let offset = 0; offset < mediaIds.length; offset += 1000) {
      titles.push(...await db.select({ id: media.id, title: media.title, releaseYear: media.releaseYear, kind: media.kind })
        .from(media).where(inArray(media.id, mediaIds.slice(offset, offset + 1000))));
    }
    const titleById = new Map(titles.map(item => [item.id, item]));
    const sourceById = new Map(previousSource.map(item => [item.titleId, item.externalTitleId]));
    const importByPlanId = new Map(matches.filter(item => !item.conflict).map(item => [
      item.canonicalTitleId ?? `new:${item.row.imdbId}`, item,
    ]));
    const affected = plan.rows.filter(item => item.operation !== 'unchanged').map(item => {
      const incomingItem = importByPlanId.get(item.titleId);
      const imported = incomingItem?.row;
      const title = titleById.get(item.titleId);
      const externalTitleId = imported?.imdbId ?? sourceById.get(item.titleId) ?? null;
      return {
        titleId: title?.id ?? null,
        imdbTitleId: externalTitleId,
        imdbUrl: externalTitleId ? `https://www.imdb.com/title/${externalTitleId}/` : null,
        title: title?.title ?? imported?.title ?? 'Unmatched title',
        year: title?.releaseYear ?? imported?.year ?? null,
        kind: title?.kind ?? imported?.mediaKind ?? null,
        operation: item.operation,
        previousSourceRating: item.previousSourceRating,
        currentRating: item.currentRating,
        incomingRating: item.incomingRating,
        localEditOverwritten: item.localEditOverwritten,
        localOnlyPreserved: item.localOnlyPreserved,
      };
    });
    const unresolved = matches.filter(item => item.conflict || !item.canonicalTitleId).map(item => ({
      imdbTitleId: item.row.imdbId, title: item.row.title, year: item.row.year,
      reason: item.reason ?? 'Identity could not be resolved safely.', conflict: item.conflict,
    }));
    const identityConflicts = matches.filter(item => item.conflict).length;
    const limited = affected.slice(0, 5000);
    return Response.json({
      importSource: 'IMDb', mode, fileRows: parsed.summary.total, validRatings: parsed.summary.validated,
      operationId: randomUUID(),
      stateFingerprint: ratingImportStateFingerprint({ previousSource, current }),
      reconciliation: plan.summary, identityConflicts,
      unresolvedCount: unresolved.filter(item => !item.conflict).length,
      affected: limited, totalAffected: affected.length, truncated: limited.length < affected.length,
      unresolved: unresolved.slice(0, 1000), unresolvedTruncated: unresolved.length > 1000,
    }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Could not preview this IMDb export.';
    return Response.json({ error: message }, { status: 400, headers: { 'Cache-Control': 'no-store' } });
  }
}
