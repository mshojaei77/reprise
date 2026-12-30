import Link from 'next/link';
import Image from 'next/image';
import { Suspense } from 'react';
import type { ReactNode } from 'react';
import { cacheStats, configureCache } from '@/lib/media/demand-cache';
import { revalidatePath } from 'next/cache';

async function cacheAction(form:FormData) {
  'use server';
  if (!await activeProfile() || !process.env.REPRISE_ASSET_DIR) return;
  await configureCache(String(form.get('action')));
  revalidatePath('/settings');
}
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { access } from 'node:fs/promises';
import { Panel } from '@/components/cinema/ui';
import { FiArchive, FiClock, FiDownload, FiImage, FiLink, FiMonitor, FiMoreHorizontal, FiSliders, FiUser, FiShield } from 'react-icons/fi';
import { ActionForm } from '@/components/cinema/forms';
import { RepairArtworkControl } from '@/components/cinema/repair-artwork';
import { activeProfile } from '@/lib/local-session';
import { isOffline } from '@/lib/offline';
import { providerRegistry, providerCredentialsConfigured } from '@/lib/providers/registry';
import { providerHealthSnapshot } from '@/lib/providers/health';
import { HistoryImportSection } from '@/components/cinema/history-import-section';
import type { Params } from '@/lib/cinema/catalog';

async function saveAppearance(_: { message: string; error?: boolean }, form: FormData) {
  'use server';
  const density = form.get('density');
  if (!await activeProfile() || (density !== 'compact' && density !== 'comfortable')) {
    return { message: 'Select a display density while signed in.', error: true };
  }
  (await cookies()).set('reprise_density', density, { httpOnly: true, sameSite: 'lax',
    secure: process.env.REPRISE_SECURE_COOKIES === 'true', maxAge: 31536000, path: '/' });
  return { message: 'Appearance saved for this browser.' };
}

export default async function Settings({ searchParams }: { searchParams: Promise<Params> }) {
  const profile = await activeProfile();
  if (!profile) redirect('/profile');
  const params = await searchParams;
  const section = typeof params.section === 'string' ? params.section : '';
  const density = (await cookies()).get('reprise_density')?.value ?? 'comfortable';
  const recommender = Boolean(process.env.RECOMMENDER_URL && process.env.RECOMMENDER_API_TOKEN);
  const assets = process.env.REPRISE_ASSET_DIR;
  return <main className="cinema-page settings-screen">
    <header className="page-heading"><h1>Settings</h1><p>Customize your Watchify experience.</p></header>
    <div className="settings-dashboard" role="region" aria-label="Settings">
      <SettingsTile icon={<FiUser />} title="Profile" description="Manage the local account and active session.">
        <Link className="cinema-button" href="/profile">Manage profile</Link>
      </SettingsTile>
      <SettingsTile id="appearance" icon={<FiMonitor />} title="Appearance" description="Choose display density and interface preferences.">
        <ActionForm action={saveAppearance} label="Save appearance">
          <label>Display density<select name="density" defaultValue={density}><option value="comfortable">Comfortable</option>
            <option value="compact">Compact</option></select></label>
        </ActionForm>
      </SettingsTile>
      <SettingsTile icon={<FiSliders />} title="Personalization" description="Shape discovery, preferences, and your Home experience.">
        <Link className="cinema-button primary" href="/taste?edit=1">Shape your taste</Link>
        <Link className="cinema-text-link" href="/taste">View Cinema DNA</Link>
      </SettingsTile>
      <SettingsTile id="library-imports" icon={<FiArchive />} title="Library and imports" description="Manage saved titles, ratings, and imports.">
        <Link className="cinema-button" href="/library">Open Library</Link>
        <Link className="cinema-button" href="/library?view=imdb-sync">IMDb Sync</Link>
        <Link className="cinema-button primary" href="/quick-add?mode=history"><FiClock /> Review history</Link>
        <Link className="cinema-text-link" href="/settings?section=history-import">Manage import decisions</Link>
      </SettingsTile>
      <SettingsTile id="integrations" icon={<FiLink />} title="Integrations" description="Provider status, usage policies, and artwork recovery.">
        {section === 'integrations' ? <Suspense fallback={<p role="status">Checking providers…</p>}><ProviderDiagnostics /></Suspense> :
          <Link className="cinema-button" href="/settings?section=integrations#integrations">Open integrations</Link>}
      </SettingsTile>
      {assets && <SettingsTile id="artwork-cache" icon={<FiImage />} title="Artwork cache" description="Manage artwork storage and background prefetch.">
        <Suspense fallback={<p role="status">Reading cache usage…</p>}><ArtworkCacheSettings /></Suspense>
      </SettingsTile>}
      <SettingsTile id="privacy" icon={<FiShield />} title="Privacy and data" description="Keep a private copy of your Watchify archive.">
        <p>Export ratings, viewing history, import decisions, collections, and taste preferences.</p>
        <a className="cinema-button" href="/api/profile/export"><FiDownload /> Export my profile</a>
      </SettingsTile>
      <SettingsTile id="advanced" icon={<FiMoreHorizontal />} title="Advanced" description="Installation diagnostics and operator tools.">
        {section === 'advanced' ? <Suspense fallback={<p role="status">Loading diagnostics…</p>}><InstallationTools assets={assets} recommender={recommender} /></Suspense> :
          <Link className="cinema-button" href="/settings?section=advanced#advanced">Open advanced settings</Link>}
      </SettingsTile>
    </div>
    {section === 'history-import' && <HistoryImportSection profile={profile} params={params} />}
  </main>;
}

function SettingsTile({ id, icon, title, description, children }: {
  id?: string; icon: ReactNode; title: string; description: string; children: ReactNode;
}) {
  return <section className="settings-tile cinema-panel" id={id}>
    <header className="settings-tile-heading">
      <span className="settings-category-icon" aria-hidden="true">{icon}</span>
      <div><h2>{title}</h2><p>{description}</p></div>
    </header>
    <div className="settings-tile-body">{children}</div>
  </section>;
}

async function ArtworkCacheSettings() {
  const cache = await cacheStats();
  return <>
        <p>{(cache.usage/1048576).toFixed(1)} / {cache.limit/1048576} MiB · {cache.files.toLocaleString()} indexed files</p>
        {cache.readOnly && <p>The web delivery cache is read-only; persistent artwork is managed by the background worker.</p>}
        <meter min="0" max={cache.limit} value={cache.usage} aria-label="Storage used"/>
        <p>{cache.hits+cache.misses ? Math.round(cache.hits*100/(cache.hits+cache.misses))+'% server hits' : 'Awaiting requests'} · {cache.waiting} waiting · {cache.active[0]} active · {cache.active[1]} background</p>
        <form action={cacheAction} className="cinema-row">
          <select name="action" aria-label="Storage limit" defaultValue={cache.limit/1048576} disabled={cache.readOnly}>
            {[512,1024,2048].map(size=><option key={size} value={size}>{size} MiB</option>)}
          </select><button className="cinema-button" disabled={cache.readOnly}>Apply budget</button>
          <button value="toggle" className="cinema-button" formAction={async () => {
            'use server';
            if (await activeProfile()) { await configureCache('toggle'); revalidatePath('/settings'); }
          }}>{cache.paused ? 'Resume' : 'Pause'} prefetch</button>
        </form>
        <form action={cacheAction}><button name="action" value="clear" className="cinema-button"
          disabled={cache.readOnly}>Clear unused cache</button></form>
        <details><summary>Advanced diagnostics</summary><p>{cache.upstream} provider requests · {cache.joined} shared · {cache.failures} failures · {cache.evictions} evictions</p>
          <p>Last recovery {cache.lastRecovery ? new Date(cache.lastRecovery).toISOString() : 'No recovery recorded'}</p>
          {Object.entries(cache.hosts).map(([name,value])=><p key={name}>{name} · {value.errors ? 'Retrying' : 'Connected'}</p>)}</details>
  </>;
}

async function ProviderDiagnostics() {
  const providerHealth = await providerHealthSnapshot();
  return <div className="cinema-stack">
        <p>Provider metadata and artwork are cached and refreshed according to each provider’s policy. Credentials are shown as configured status only.</p>
        <div className="cinema-grid">
          {providerRegistry.map(provider => {
            const configured = providerCredentialsConfigured(provider);
            const health = providerHealth.providers[provider.id];
            const providerStatus = provider.requiredEnv.length && !configured ? 'Credentials required' : provider.state.replaceAll('_', ' ');
            const metadataStatus = provider.id === 'trakt'
              ? health?.recommendations?.status ?? 'not tested' : health?.metadata?.status ?? 'not tested';
            const artworkStatus = provider.id === 'trakt' ? 'not requested' : health?.artwork?.status ?? 'not tested';
            return <section className="cinema-panel" key={provider.id}>
              <h3>{provider.name}</h3>
              <p>{providerStatus}</p>
              {provider.requiredEnv.length > 0 && <p>Credentials configured: {configured ? 'yes' : 'no'}.</p>}
              <p>{provider.id === 'trakt' ? 'Related titles: ' : 'Metadata: '}{metadataStatus} · Artwork: {artworkStatus}</p>
              <p>{provider.capabilities.join(' · ')}</p>
              <p>Usage policy: {provider.usagePolicy.state.replaceAll('_', ' ')}.</p>
              <p>{provider.cachePolicy}</p>
              <p>{provider.attribution}</p>
              <a className="cinema-text-link" href={provider.documentationUrl} rel="noreferrer">Provider documentation</a>
              <a className="cinema-text-link" href={provider.termsUrl} rel="noreferrer">Usage terms</a>
              {provider.policyDetails && <details><summary>Advanced policy details</summary>
                <ul>{Object.entries(provider.policyDetails).map(([field, value]) => <li key={field}><strong>{field}:</strong> {value}</li>)}</ul>
              </details>}
            </section>;
          })}
        </div>
        <p>Artwork worker index: {providerHealth.cacheFiles} files · {Math.round(providerHealth.cacheBytes / 1024 / 1024)} MB ·
          {providerHealth.artworkByType.poster ?? 0} posters · {providerHealth.artworkByType.backdrop ?? 0} backdrops ·
          {providerHealth.artworkByType.portrait ?? 0} portraits · {providerHealth.artworkByType.episode ?? 0} episode stills.</p>
        <p>OMDb worker requests today: {providerHealth.omdbRequests}/{providerHealth.dailyLimit}.</p>
        <p>Watchmode credits this UTC month: {providerHealth.watchmodeCreditsUsed}/{providerHealth.watchmodeCreditLimit}.
          The worker requests availability only for mapped IMDb titles and caches non-image rows for up to 30 days.</p>
        <RepairArtworkControl />
      </div>;
}

async function InstallationTools({ assets, recommender }: { assets?: string; recommender: boolean }) {
  const assetAvailable = assets ? await access(assets).then(() => true, () => false) : false;
  return <>
      <div className="analytics-grid"><Panel title="Metadata providers"><p>{isOffline() ? 'Offline mode is active. External metadata requests are blocked.' :
        'External metadata is enabled for this installation.'}</p>
        <p>Local posters and backdrops: {assetAvailable ? 'asset mount available' : 'asset mount unavailable'}.</p></Panel>
      <Panel title="Local recommender"><p>{recommender ? 'A local service endpoint is configured.' : 'No recommender endpoint is configured.'}</p>
        <p>Semantic search needs an indexed catalog and the pinned local MiniLM encoder. Rewatch ranking uses its separate viewing-history heuristic.</p></Panel>
      <Panel title="Artwork and data credits">
        <Image src="/images/tmdb-logo.svg" alt="The Movie Database (TMDB) logo" width={93} height={67} unoptimized />
        <p>This product uses the TMDB API but is not endorsed or certified by TMDB. TMDB metadata and artwork are provided by <a href="https://www.themoviedb.org/" rel="noreferrer">The Movie Database</a>.</p>
        <p>OMDb poster images are attributed to <a href="https://www.omdbapi.com/" rel="noreferrer">OMDb</a> and its contributors under CC BY-NC 4.0.</p>
        <p>OMDb poster downloads use the standard metadata API and remain subject to its daily request limit.</p>
      </Panel>
      <Panel title="Application configuration"><p>Network, storage, provider credentials, secure cookies, and model device are managed by the operator in Docker Compose.</p>
        <p>Changes to the installation configuration require a service restart.</p></Panel>
      </div>
      <Panel title="Catalog import">
      <p>Catalog imports update the installation’s shared catalog, so the operator runs them from the host. Supported formats: JSON, CSV, IMDb, Letterboxd, Trakt.</p>
      <details><summary>Show local import and indexing commands</summary>
        <pre className="overflow-x-auto text-sm"><code>{'docker compose run --rm --no-deps -T migrate node deploy/import-catalog.mjs json - < titles.json\n' +
          'docker compose run --rm --no-deps migrate node deploy/index-catalog.mjs'}</code></pre>
        <p>Replace <code>json</code> with <code>csv</code>, <code>imdb</code>, <code>letterboxd</code>, or <code>trakt</code> as appropriate. Catalog imports do not import personal history.</p>
      </details>
      </Panel>
  </>;
}
