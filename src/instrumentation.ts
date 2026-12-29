export async function register() {
  if (process.env.NEXT_RUNTIME !== 'nodejs') return;
  const timer = setTimeout(() => {
    void import('@/lib/cinema/discovery').then(module => module.warmRecommendationSnapshots()).catch(() => {});
    void import('@/lib/cinema/smart-watchlists').then(module => module.startSmartWatchlistRefreshWorker()).catch(() => {});
  }, 5_000);
  timer.unref?.();
}
