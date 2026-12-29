'use client';

import { useMemo, useState } from 'react';
import type { WatchmodeSource } from '@/lib/providers/watchmode';

const typeLabels: Record<string, string> = {
  sub: 'Subscription',
  rent: 'Rent',
  buy: 'Buy',
  free: 'Free',
  tveverywhere: 'TV provider',
};

export function AvailabilitySources({ sources }: { sources: WatchmodeSource[] }) {
  const [selectedProvider, setSelectedProvider] = useState('');
  const providers = useMemo(() => [...new Set(sources.map(source => source.name))].sort((a, b) => a.localeCompare(b)), [sources]);
  const filtered = selectedProvider ? sources.filter(source => source.name === selectedProvider) : sources;
  const grouped = new Map<string, WatchmodeSource[]>();
  for (const source of filtered) grouped.set(source.region, [...(grouped.get(source.region) ?? []), source]);

  return <div className="cinema-stack">
    <label>Filter by service<select value={selectedProvider} onChange={event => setSelectedProvider(event.target.value)}>
      <option value="">All services</option>
      {providers.map(provider => <option value={provider} key={provider}>{provider}</option>)}
    </select></label>
    {[...grouped].sort(([a], [b]) => a.localeCompare(b)).map(([region, entries]) => <section key={region} className="cinema-stack">
      <h3>{region}</h3>
      <ul className="cinema-list">
        {entries.map(source => {
          const coverage = [source.seasons !== null && source.seasons > 0 && `${source.seasons} seasons`,
            source.episodes !== null && source.episodes > 0 && `${source.episodes} episodes`].filter(Boolean);
          return <li key={`${region}:${source.sourceId}:${source.type}:${source.format ?? ''}:${source.webUrl}`}>
            <strong>{source.name}</strong> · {typeLabels[source.type] ?? source.type}
            {source.format && <span> · {source.format}</span>}
            {source.price && <span> · {source.price}</span>}
            {coverage.length > 0 && <span> · {coverage.join(', ')}</span>}
            {' '}<a href={source.webUrl} target="_blank" rel="noopener noreferrer">Open provider</a>
          </li>;
        })}
      </ul>
    </section>)}
    {filtered.length === 0 && <p>No sources match this service.</p>}
  </div>;
}
