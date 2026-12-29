export function eligibleRecommendations<T extends { id: string }>(
  candidates: readonly T[],
  ineligibleIds: ReadonlySet<string>,
) {
  return candidates.filter(candidate => !ineligibleIds.has(candidate.id));
}
