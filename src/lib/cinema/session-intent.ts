export type SessionIntent = {
  kind: string;
  mood: string;
  minutes: number | null;
  exploration: 'familiar' | 'more';
};

type SessionTitle = {
  kind: string;
  sourceType: string | null;
  language: string | null;
  genres: readonly string[] | null;
  moods: readonly string[] | null;
  themes: readonly string[] | null;
  runtimeMinutes: number | null;
};

export type SessionCandidate = { title: SessionTitle; redundancy: number; rerank_score: number };

export function filterSessionCandidates<T extends SessionCandidate>(candidates: readonly T[], intent: SessionIntent) {
  const mood = intent.mood.trim().toLocaleLowerCase('en-US');
  const filtered = candidates.filter(({ title }) => {
    const matchesKind = !intent.kind || (intent.kind === 'anime'
      ? title.sourceType?.toLocaleLowerCase('en-US').includes('anime') ||
        (title.language === 'ja' && title.genres?.includes('Animation'))
      : title.kind === intent.kind);
    const matchesMood = !mood || [title.moods, title.themes, title.genres]
      .some(values => values?.some(value => value.toLocaleLowerCase('en-US').includes(mood)));
    const matchesTime = !intent.minutes || Boolean(title.runtimeMinutes && title.runtimeMinutes <= intent.minutes);
    return matchesKind && matchesMood && matchesTime;
  });
  return intent.exploration === 'more'
    ? [...filtered].sort((a, b) => a.redundancy - b.redundancy || b.rerank_score - a.rerank_score)
    : [...filtered];
}
