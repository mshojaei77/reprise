import Link from 'next/link';
import { redirect } from 'next/navigation';
import { Hero, Metrics, Panel } from '@/components/cinema/ui';
import { explicitPreferences, signals, tastePreferencesReviewed } from '@/lib/cinema/personal';
import { activeProfile, signIn, signOut } from '@/lib/local-session';

async function login(form: FormData) {
  'use server';
  const username = form.get('username');
  const password = form.get('password');
  if (typeof username === 'string' && typeof password === 'string'
    && await signIn(username.trim().toLowerCase(), password)) redirect('/catalog');
  redirect('/profile?failed=1');
}

async function logout() {
  'use server';
  await signOut();
  redirect('/profile');
}

export default async function Profile({
  searchParams,
}: {
  searchParams: Promise<{ failed?: string }>;
}) {
  const profile = await activeProfile();
  const [history, preferences, preferencesReviewed] = profile
    ? await Promise.all([signals(profile), explicitPreferences(profile), tastePreferencesReviewed(profile)])
    : [[], [], false] as const;
  const rated = history.filter(item => item.state.rating !== null).length;
  const watched = history.filter(item => item.state.watchCount > 0).length;
  const viewings = history.reduce((total, item) => total + item.state.watchCount, 0);
  const watchlisted = history.filter(item => item.state.watchlisted).length;

  return <main className="cinema-page">
    <Hero title="Local profile" label="Your private cinema">
      <p>Your viewing history, notes, ratings, and taste preferences stay on this Reprise installation.</p>
    </Hero>
    <div className="narrow-panel cinema-stack">
      {profile ? <>
        <Panel title="Your local archive">
          <p>Ratings are not watch confirmations. Reprise keeps them separate in your personal archive.</p>
          <Metrics items={[
            ['Rated titles', rated],
            ['Confirmed watched titles', watched],
            ['Confirmed viewings', viewings],
            ['Watchlist titles', watchlisted],
            ['Explicit interests', preferences.length],
          ]} />
          <div className="cinema-row">
            <Link className="cinema-button" href="/library">Open library</Link>
            <Link className="cinema-button" href="/diary">Open diary</Link>
            <Link className="cinema-button" href="/watchlist">Open watchlist</Link>
          </div>
        </Panel>
        <Panel title="Your taste settings">
          <p>{preferencesReviewed
            ? preferences.length
              ? `${preferences.length} selected interests are saved separately from learned taste.`
              : 'You reviewed the suggestions and chose no explicit interests. Your learned profile remains active.'
            : 'Suggested interests have not been saved. Review them before they influence recommendations.'}</p>
          <div className="cinema-row">
            <Link className="cinema-button primary" href="/taste/refine">
              {preferencesReviewed ? 'Edit taste preferences' : 'Review suggested interests'}
            </Link>
            <Link className="cinema-button" href="/taste">View learned taste</Link>
          </div>
        </Panel>
        <Panel title="Keep a copy">
          <p>Download your ratings, viewing events, imported-history decisions, collections, and explicit preferences.</p>
          <a className="cinema-button" href="/api/profile/export">Download profile archive</a>
        </Panel>
        <Panel title="Your session">
          <p>Sign out of this local profile on this device.</p>
          <form action={logout}><button type="submit" className="cinema-button">Sign out</button></form>
        </Panel>
      </> : <Panel title="Sign in">
        <form action={login} className="cinema-form">
          {(await searchParams).failed && <p role="alert">Sign-in failed.</p>}
          <p>Use the account created by your Reprise operator. Once signed in, log a title to start your library.</p>
          <label className="grid gap-1">
            Username
            <input name="username" required maxLength={40} autoComplete="username" />
          </label>
          <label className="grid gap-1">
            Password
            <input name="password" type="password" required maxLength={64} autoComplete="current-password" />
          </label>
          <button type="submit" className="cinema-button primary">Sign in</button>
        </form>
        <Link href="/discover" className="cinema-text-link">Browse the catalog</Link>
      </Panel>}
    </div>
  </main>;
}
