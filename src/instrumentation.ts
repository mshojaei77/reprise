export async function register() {
  if (process.env.NEXT_RUNTIME !== 'nodejs') return;
  const timer = setTimeout(() => {
    void import('@/lib/cinema/discovery').then(module => module.warmRecommendationSnapshots()).catch(() => {});
  }, 5_000);
  timer.unref?.();
}
