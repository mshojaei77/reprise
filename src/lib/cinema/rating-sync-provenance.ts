export function ratingSyncProvenance(input: {
  currentRating: number | null;
  currentSource: string | null;
  currentUpdatedAt: Date | null;
  latestRatingEventSource: string | null;
  latestRatingEventAt: Date | null;
}) {
  return input.currentRating !== null
    ? { source: input.currentSource, changedAt: input.currentUpdatedAt }
    : { source: input.latestRatingEventSource, changedAt: input.latestRatingEventAt };
}
