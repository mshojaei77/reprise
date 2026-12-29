// Evaluate in the browser after the route has rendered. No URLs, query strings,
// titles, response bodies, or account identifiers are returned.
(async () => {
  const entries = async (type) => {
    if (!PerformanceObserver.supportedEntryTypes.includes(type)) return null;
    const observer = new PerformanceObserver(() => {});
    observer.observe({ type, buffered: true });
    const records = observer.takeRecords();
    observer.disconnect();
    return records;
  };
  const navigation = performance.getEntriesByType('navigation')[0];
  const resources = performance.getEntriesByType('resource');
  const api = resources.filter(resource => new URL(resource.name).pathname.startsWith('/api/'));
  const artwork = api.filter(resource => new URL(resource.name).pathname.startsWith('/api/assets'));
  const times = resources.map(resource => ({
    type: resource.initiatorType,
    startMs: Math.round(resource.startTime),
    ttfbMs: resource.responseStart ? Math.round(resource.responseStart - resource.startTime) : null,
    endMs: Math.round(resource.responseEnd),
    transferBytes: resource.transferSize,
    serverTiming: resource.serverTiming.map(metric => ({ name: metric.name, duration: metric.duration })),
  }));
  const lcp = (await entries('largest-contentful-paint'))?.at(-1)?.startTime;
  const shifts = (await entries('layout-shift'))?.filter(entry => !entry.hadRecentInput);
  let cls = null;
  if (shifts) {
    cls = 0;
    let start = -Infinity;
    let previous = -Infinity;
    let score = 0;
    for (const shift of shifts) {
      if (shift.startTime - previous >= 1000 || shift.startTime - start >= 5000) {
        start = shift.startTime;
        score = 0;
      }
      previous = shift.startTime;
      score += shift.value;
      cls = Math.max(cls, score);
    }
  }
  return {
    navigationType: navigation.type,
    ttfbMs: navigation.responseStart,
    loadMs: navigation.loadEventEnd || null,
    fcpMs: performance.getEntriesByName('first-contentful-paint', 'paint')[0]?.startTime ?? null,
    lcpMs: lcp ?? null,
    cls,
    longTaskMs: (await entries('longtask'))?.map(task => Math.round(task.duration)) ?? null,
    apiRequests: api.length,
    artworkRequests: artwork.map(resource => ({
      durationMs: Math.round(resource.duration),
      transferBytes: resource.transferSize,
    })),
    resources: times,
  };
})()
