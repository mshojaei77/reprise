export type DiverseCandidate = {
  id: string;
  score: number;
  groupId: string | null;
  features: string[];
  sources: string[];
};

export type RankedDiverseCandidate = DiverseCandidate & {
  rerankScore: number;
  redundancy: number;
};

function similarity(left: DiverseCandidate, right: DiverseCandidate, leftFeatures: Set<string>, rightFeatures: Set<string>) {
  if (left.groupId && left.groupId === right.groupId) return 1;
  if (!leftFeatures.size && !rightFeatures.size) return 0;
  let intersection = 0;
  for (const feature of leftFeatures) if (rightFeatures.has(feature)) intersection += 1;
  return intersection / (leftFeatures.size + rightFeatures.size - intersection);
}

export function rerankDiverseCandidates(
  candidates: readonly DiverseCandidate[],
  options: { limit: number; maxPerGroup: number; diversity: number },
): RankedDiverseCandidate[] {
  const { limit, maxPerGroup, diversity } = options;
  if (!Number.isInteger(limit) || limit < 1 || !Number.isInteger(maxPerGroup) || maxPerGroup < 1 ||
      !Number.isFinite(diversity) || diversity < 0 || diversity > 1) {
    throw new RangeError('Invalid diversity ranking controls.');
  }
  const unique = new Map<string, DiverseCandidate>();
  for (const candidate of candidates) {
    if (!candidate.id || !Number.isFinite(candidate.score) || candidate.score < 0 || candidate.score > 1) {
      throw new RangeError('Candidate IDs and scores must be valid.');
    }
    const current = unique.get(candidate.id);
    if (!current || candidate.score > current.score) unique.set(candidate.id, candidate);
  }
  const remaining = [...unique.values()].map(candidate => ({
    candidate, features: new Set(candidate.features), redundancy: 0,
  }));
  const selected: RankedDiverseCandidate[] = [];
  const groupCounts = new Map<string, number>();
  while (remaining.length && selected.length < limit) {
    let bestIndex = -1;
    let bestValue = Number.NEGATIVE_INFINITY;
    let bestRedundancy = 0;
    for (let index = 0; index < remaining.length; index += 1) {
      const { candidate, redundancy } = remaining[index];
      if (candidate.groupId && (groupCounts.get(candidate.groupId) ?? 0) >= maxPerGroup) continue;
      const value = candidate.score - diversity * redundancy;
      if (value > bestValue || (value === bestValue && candidate.id.localeCompare(remaining[bestIndex]?.candidate.id ?? '') < 0)) {
        bestIndex = index;
        bestValue = value;
        bestRedundancy = redundancy;
      }
    }
    if (bestIndex < 0) break;
    const [{ candidate, features }] = remaining.splice(bestIndex, 1);
    selected.push({ ...candidate, rerankScore: Math.round(bestValue * 10000) / 10000, redundancy: bestRedundancy });
    if (candidate.groupId) groupCounts.set(candidate.groupId, (groupCounts.get(candidate.groupId) ?? 0) + 1);
    for (const entry of remaining) {
      entry.redundancy = Math.max(entry.redundancy, similarity(entry.candidate, candidate, entry.features, features));
    }
  }
  return selected;
}
