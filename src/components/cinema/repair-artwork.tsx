'use client';

import { useEffect, useState } from 'react';

type ProviderCheck = { provider: string; metadata: string; artwork: string };
type RepairProgress = {
  repairId: string;
  total: number;
  available: number;
  remaining: number;
  failed: number;
  complete: boolean;
  byType: Record<string, Record<string, number>>;
};
type RepairRun = RepairProgress & {
  providers?: ProviderCheck[];
  remainingUnqueued?: number;
};

const labels: Record<string, string> = {
  poster: 'posters', backdrop: 'backdrops', portrait: 'portraits',
  story: 'story artwork', episode: 'episode images', logo: 'logos',
};
const recoveryOrder = ['poster', 'backdrop', 'story', 'portrait', 'episode', 'logo'];

function progressMessage(repair: RepairRun | null) {
  if (!repair || repair.complete) return null;
  const activeType = recoveryOrder.find(type => {
    const counts = repair.byType[type];
    return counts && (counts.pending ?? 0) + (counts.downloading ?? 0) > 0;
  });
  return activeType ? `Recovering ${labels[activeType]}…` : 'Recovering artwork…';
}

export function RepairArtworkControl() {
  const [checking, setChecking] = useState(false);
  const [repair, setRepair] = useState<RepairRun | null>(null);
  const [message, setMessage] = useState('');

  useEffect(() => {
    if (!repair?.repairId || repair.complete) return;
    let active = true;
    const poll = async () => {
      try {
        const query = new URLSearchParams({ repairId: repair.repairId });
        const response = await fetch('/api/artwork/repair?' + query, { cache: 'no-store' });
        if (!response.ok) return;
        const result = await response.json() as RepairProgress;
        if (active) setRepair(current => current?.repairId === result.repairId
          ? { ...current, ...result } : current);
      } catch {
        if (active) setMessage('Recovery is still running; progress will refresh when the worker is available.');
      }
    };
    const timer = setInterval(() => { void poll(); }, 3000);
    void poll();
    return () => { active = false; clearInterval(timer); };
  }, [repair?.repairId, repair?.complete]);

  async function startRepair() {
    setChecking(true);
    setMessage('Checking providers…');
    try {
      const response = await fetch('/api/artwork/repair', { method: 'POST', headers: { Accept: 'application/json' } });
      const result = await response.json() as RepairRun & { error?: string };
      if (!response.ok) throw new Error(result.error ?? 'repair_unavailable');
      setRepair(result);
      const healthy = result.providers?.filter(provider => provider.metadata === 'healthy' || provider.artwork === 'healthy').length ?? 0;
      setMessage(healthy ? 'Recovering posters…' : 'Provider checks completed; eligible recovery jobs are queued.');
    } catch (error) {
      setMessage(error instanceof Error && error.message === 'sign_in_required'
        ? 'Sign in to repair artwork.' : 'Could not start artwork recovery.');
    } finally {
      setChecking(false);
    }
  }

  const byType = repair?.byType ?? {};
  const typeNames = [...new Set([...Object.keys(byType), 'poster', 'backdrop', 'portrait', 'story', 'episode'])];
  const progress = checking ? 'Checking providers…' : progressMessage(repair) ?? message;
  return <section className="cinema-stack" aria-labelledby="repair-artwork-heading">
    <h3 id="repair-artwork-heading">Artwork recovery</h3>
    <p>Recheck providers, retry eligible failures, and queue missing catalog artwork. Existing cached files are kept.</p>
    <button className="cinema-button primary" type="button" onClick={startRepair} disabled={checking || Boolean(repair && !repair.complete)}>
      {checking ? 'Checking providers…' : repair && !repair.complete ? 'Repair running…' : 'Repair missing artwork'}
    </button>
    {progress && <p role="status" aria-live="polite">{progress}</p>}
    {repair && <div className="cinema-stack" aria-live="polite">
      <p>Recovered {repair.available} of {repair.total} queued assets · {repair.remaining} pending · {repair.failed} failed.
        {repair.remainingUnqueued ? ` ${repair.remainingUnqueued} more assets remain in the catalog scan.` : ''}</p>
      {typeNames.some(type => (byType[type] && Object.values(byType[type]).some(count => count > 0))) &&
        <ul className="cinema-meta">
          {typeNames.map(type => {
            const counts = byType[type];
            const total = counts ? Object.values(counts).reduce((sum, count) => sum + count, 0) : 0;
            const available = counts?.available ?? 0;
            return total ? <li key={type}>{labels[type] ?? type}: {available}/{total}</li> : null;
          })}
        </ul>}
      {repair.providers && <p className="cinema-meta">Provider checks: {repair.providers.map(provider =>
        `${provider.provider} ${provider.metadata}/${provider.artwork}`).join(' · ')}</p>}
    </div>}
  </section>;
}
