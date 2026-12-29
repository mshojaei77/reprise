import Link from 'next/link';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { access } from 'node:fs/promises';
import { Panel } from '@/components/cinema/ui';
import { FiClock, FiDownload, FiUser } from 'react-icons/fi';
import { ActionForm } from '@/components/cinema/forms';
import { RepairArtworkControl } from '@/components/cinema/repair-artwork';
import { activeProfile } from '@/lib/local-session';
import { isOffline } from '@/lib/offline';
import { providerRegistry, providerCredentialsConfigured } from '@/lib/providers/registry';
import { providerHealthSnapshot } from '@/lib/providers/health';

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

export default async function Settings() {
  if (!await activeProfile()) redirect('/profile');
  const density = (await cookies()).get('reprise_density')?.value ?? 'comfortable';
  const recommender = Boolean(process.env.RECOMMENDER_URL && process.env.RECOMMENDER_API_TOKEN);
  const assets = process.env.REPRISE_ASSET_DIR;
  const assetAvailable = assets ? await access(assets).then(() => true, () => false) : false;
  const providerHealth = await providerHealthSnapshot();
  return <main className="cinema-page">
    <header className="page-heading"><h1>Settings</h1><p>Your account, display, and archive.</p></header>
    <div className="analytics-grid">
      <Panel title="Account"><Link className="cinema-button" href="/profile"><FiUser /> Manage session</Link></Panel>
      <Panel title="Appearance">
        <ActionForm action={saveAppearance} label="Save appearance">
          <label>Display density<select name="density" defaultValue={density}><option value="comfortable">Comfortable</option>
            <option value="compact">Compact</option></select></label>
        </ActionForm></Panel>
      <Panel title="Your archive"><p>Download a private copy of your ratings, viewing history, and preferences.</p>
        <a className="cinema-button" href="/api/profile/export"><FiDownload /> Export my profile</a></Panel>
      <Panel title="Imported viewing history">
        <p>Confirm which films and series you remember watching.</p>
        <Link className="cinema-button primary" href="/quick-add?mode=history"><FiClock /> Review title by title</Link>
        <Link className="cinema-text-link" href="/history-import">Manage import decisions</Link>
      </Panel>
    </div>
    <details className="cinema-panel" id="integrations">
      <summary>Provider integrations</summary>
      <div className="cinema-stack">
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
        <p>Local artwork cache: {providerHealth.cacheFiles} files · {Math.round(providerHealth.cacheBytes / 1024 / 1024)} MB ·
          {providerHealth.artworkByType.poster ?? 0} posters · {providerHealth.artworkByType.backdrop ?? 0} backdrops ·
          {providerHealth.artworkByType.portrait ?? 0} portraits · {providerHealth.artworkByType.episode ?? 0} episode stills.</p>
        <p>OMDb worker requests today: {providerHealth.omdbRequests}/{providerHealth.dailyLimit}.</p>
        <p>Watchmode credits this UTC month: {providerHealth.watchmodeCreditsUsed}/{providerHealth.watchmodeCreditLimit}.
          The worker requests availability only for mapped IMDb titles and caches non-image rows for up to 30 days.</p>
        <RepairArtworkControl />
      </div>
    </details>
    <details className="cinema-panel" id="data"><summary>Installation and import tools</summary>
      <div className="analytics-grid"><Panel title="Metadata providers"><p>{isOffline() ? 'Offline mode is active. External metadata requests are blocked.' :
        'External metadata is enabled for this installation.'}</p>
        <p>Local posters and backdrops: {assetAvailable ? 'asset mount available' : 'asset mount unavailable'}.</p>
        {!isOffline() && <Link className="cinema-button" href="/provider">Browse TMDB</Link>}</Panel>
      <Panel title="Local recommender"><p>{recommender ? 'A local service endpoint is configured.' : 'No recommender endpoint is configured.'}</p>
        <p>Semantic search needs an indexed catalog and the pinned local MiniLM encoder. Rewatch ranking uses its separate viewing-history heuristic.</p></Panel>
      <Panel title="Artwork and data credits">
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
    </details>
  </main>;
}
