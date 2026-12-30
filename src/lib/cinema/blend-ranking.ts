export type BlendCandidate = { id: string; scoreA: number; scoreB: number };
export type MovieNightVote = 'yes' | 'maybe' | 'veto' | null;

export function rankMovieNightVotes<T extends { voteA: MovieNightVote; voteB: MovieNightVote; rerank_score: number }>(items: readonly T[]) {
  const vetoed = items.filter(item => item.voteA === 'veto' || item.voteB === 'veto');
  const rank = (item: T) => Number(item.voteA === 'yes' && item.voteB === 'yes') * 2 +
    Number(item.voteA === 'yes' || item.voteB === 'yes');
  const ranked = items.filter(item => item.voteA !== 'veto' && item.voteB !== 'veto')
    .slice().sort((a, b) => rank(b) - rank(a) || b.rerank_score - a.rerank_score);
  return { ranked, vetoed };
}

export function fairBlendScore(scoreA: number, scoreB: number): number {
  if (!Number.isFinite(scoreA) || !Number.isFinite(scoreB) || scoreA < 0 || scoreA > 1 || scoreB < 0 || scoreB > 1) {
    throw new RangeError('Blend scores must be between zero and one.');
  }
  if (scoreA === 0 || scoreB === 0) return 0;
  return Math.round((2 * scoreA * scoreB / (scoreA + scoreB)) * 10000) / 10000;
}

export function rankBlendCandidates(candidates: readonly BlendCandidate[]) {
  const unique = new Map<string, BlendCandidate>();
  for (const candidate of candidates) {
    if (!candidate.id) throw new RangeError('Blend candidate IDs cannot be empty.');
    const current = unique.get(candidate.id);
    if (!current || fairBlendScore(candidate.scoreA, candidate.scoreB) > fairBlendScore(current.scoreA, current.scoreB)) {
      unique.set(candidate.id, candidate);
    }
  }
  return [...unique.values()].map(candidate => ({ ...candidate, score: fairBlendScore(candidate.scoreA, candidate.scoreB) }))
    .filter(candidate => candidate.score > 0)
    .sort((a, b) => b.score - a.score || a.id.localeCompare(b.id));
}
