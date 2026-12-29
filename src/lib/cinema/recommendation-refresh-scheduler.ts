export type RecommendationRefresh = (profile: string, savedRevision?: string) => Promise<void>;
export type ScheduleRecommendationRefresh = (
  profile: string,
  savedRevision?: string,
  force?: boolean,
) => void;

type PendingRefresh = {
  timer?: ReturnType<typeof setTimeout>;
  active: boolean;
  lastCheckAt: number;
  followUp?: { savedRevision?: string; force: boolean };
};

export function createRecommendationRefreshScheduler(
  refresh: RecommendationRefresh,
  delayMs = 250,
  revisionCheckMs = 30_000,
): ScheduleRecommendationRefresh {
  if (!Number.isFinite(delayMs) || delayMs < 0 || !Number.isFinite(revisionCheckMs) || revisionCheckMs < 0) {
    throw new RangeError('Recommendation refresh delays must be nonnegative finite numbers.');
  }
  const pending = new Map<string, PendingRefresh>();

  const queue = (profile: string, savedRevision: string | undefined, force: boolean) => {
    let state = pending.get(profile);
    if (!state) {
      state = { active: false, lastCheckAt: 0 };
      pending.set(profile, state);
    }
    if (state.active) {
      if (force) state.followUp = { savedRevision, force };
      return;
    }
    if (!force && savedRevision && Date.now() - state.lastCheckAt < revisionCheckMs) return;
    if (state.timer) return;

    state.timer = setTimeout(() => {
      state!.timer = undefined;
      state!.active = true;
      state!.lastCheckAt = Date.now();
      void refresh(profile, savedRevision).catch(() => {}).finally(() => {
        state!.active = false;
        const followUp = state!.followUp;
        state!.followUp = undefined;
        if (followUp) queue(profile, followUp.savedRevision, followUp.force);
      });
    }, delayMs);
    state.timer.unref?.();
  };

  return (profile, savedRevision, force = false) => {
    if (profile.trim()) queue(profile, savedRevision, force);
  };
}
