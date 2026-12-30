import { createHash } from 'node:crypto';

type PreviousSourceRating = {
  titleId: string;
  externalTitleId: string;
  rating: number;
  sourceHash: string;
};

type CurrentRating = {
  titleId: string;
  rating: number | null;
  source: string | null;
  ratingRevision: number;
  viewingStatus: string | null;
};

export function ratingImportStateFingerprint(input: {
  previousSource: readonly PreviousSourceRating[];
  current: readonly CurrentRating[];
}) {
  const previous = input.previousSource.map(row => [
    row.titleId, row.externalTitleId, row.rating, row.sourceHash,
  ]).sort(([a], [b]) => String(a).localeCompare(String(b)));
  const current = input.current.map(row => [
    row.titleId, row.rating, row.source, row.ratingRevision, row.viewingStatus,
  ]).sort(([a], [b]) => String(a).localeCompare(String(b)));
  return createHash('sha256').update(JSON.stringify({ previous, current })).digest('hex');
}
