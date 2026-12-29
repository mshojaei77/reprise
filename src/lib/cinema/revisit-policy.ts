export type AutomaticRevisitState = {
  lastWatchedAt?: Date | null;
  wantsToRewatch?: boolean;
  notInterested?: boolean;
  hidden?: boolean;
};

export function isAutomaticRevisitEligible(
  state: AutomaticRevisitState,
  recentlyConfirmedWithUnknownDate: boolean,
  now = new Date(),
  cooldownDays = 30,
) {
  if (!Number.isFinite(cooldownDays) || cooldownDays < 0) {
    throw new RangeError('Revisit cooldown must be a nonnegative number of days.');
  }
  if (state.hidden || state.notInterested || state.wantsToRewatch || recentlyConfirmedWithUnknownDate) return false;
  if (!state.lastWatchedAt || Number.isNaN(state.lastWatchedAt.getTime())) return true;
  return state.lastWatchedAt.getTime() < now.getTime() - cooldownDays * 86400000;
}
