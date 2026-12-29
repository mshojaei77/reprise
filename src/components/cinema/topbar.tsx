'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useRef, type FormEvent } from 'react';
import { FiBookOpen, FiBookmark, FiCompass, FiFilm, FiHome, FiMenu, FiPlus, FiRepeat, FiSearch, FiSettings, FiStar, FiBarChart2 } from 'react-icons/fi';

const links = [
  ['/', 'Home', FiHome], ['/discover', 'Discover', FiCompass], ['/quick-add', 'Quick Add', FiPlus],
  ['/library', 'Library', FiFilm], ['/watchlist', 'Watchlist', FiBookmark], ['/rewatches', 'Rewatch', FiRepeat],
  ['/taste', 'Cinema DNA', FiStar], ['/diary', 'Diary', FiBookOpen], ['/statistics', 'Statistics', FiBarChart2],
  ['/settings', 'Settings', FiSettings],
] as const;

const prefetched = new Set<string>();
let prefetchWindowStart = 0;
let prefetchWindowCount = 0;
function prefetchOnIntent(router: ReturnType<typeof useRouter>, href: string) {
  const now = Date.now();
  if (now - prefetchWindowStart >= 5000) {
    prefetchWindowStart = now;
    prefetchWindowCount = 0;
  }
  if (prefetched.has(href) || prefetchWindowCount >= 3) return;
  prefetched.add(href);
  prefetchWindowCount += 1;
  router.prefetch(href);
  if (prefetched.size > 24) prefetched.delete(prefetched.values().next().value!);
}

export function Navigation({ compact = false }: { compact?: boolean }) {
  const pathname = usePathname();
  const router = useRouter();
  return <nav className={compact ? 'mobile-links' : 'side-links'} aria-label="Main navigation">
    {links.map(([href, label, Icon]) => {
      const active = pathname === href || (href !== '/' && pathname.startsWith(`${href}/`));
      return <Link key={href} href={href} aria-current={active ? 'page' : undefined}
        prefetch={false}
        onMouseEnter={() => prefetchOnIntent(router, href)}
        onFocus={() => prefetchOnIntent(router, href)}
        onClick={event => event.currentTarget.closest('details')?.removeAttribute('open')}>
        <Icon aria-hidden="true" /><span>{label}</span>
      </Link>;
    })}
  </nav>;
}

export function Brand() {
  return <Link className="cinema-brand" href="/"><span><svg viewBox="0 0 40 40" aria-hidden="true"><path fill="currentColor" d="M1 7h8l6 17 5-12 5 12 6-17h8L28 35h-6l-2-6-2 6h-6Z"/></svg>Watchify</span>
    <small>Cinema, tuned to you.</small></Link>;
}

export function Topbar({ account }: { account?: string }) {
  const search = useRef<HTMLInputElement>(null);
  const shortcutHint = useRef<HTMLElement>(null);
  const router = useRouter();
  useEffect(() => {
    if (shortcutHint.current && !matchMedia('(pointer: coarse)').matches) {
      shortcutHint.current.textContent = /Mac/.test(navigator.platform) ? 'Cmd + K' : 'Ctrl + K';
    }
    function shortcut(event: KeyboardEvent) {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        search.current?.focus();
      }
    }
    window.addEventListener('keydown', shortcut);
    return () => window.removeEventListener('keydown', shortcut);
  }, []);
  function submitSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const query = search.current?.value.trim();
    router.push(query ? `/discover?q=${encodeURIComponent(query)}` : '/discover');
  }
  return <header className="cinema-topbar">
    <details className="mobile-menu"><summary aria-label="Navigation"><FiMenu /></summary><Navigation compact /></details>
    <form onSubmit={submitSearch} role="search" className="global-search">
      <FiSearch aria-hidden="true" />
      <input ref={search} name="q" maxLength={200} aria-label="Search the catalog" placeholder="Search titles, people, genres…" />
      <kbd ref={shortcutHint} aria-hidden="true" />
    </form>
    <Link href={account ? '/quick-add' : '/profile'} prefetch={false}
      onMouseEnter={() => prefetchOnIntent(router, account ? '/quick-add' : '/profile')}
      className="cinema-button primary quick-link"><FiPlus aria-hidden="true" /> Quick Add</Link>
    {account ? <details className="account-menu">
      <summary aria-label={`Account: ${account}`} className="account-avatar">{account.charAt(0).toUpperCase()}</summary>
      <div><strong>{account}</strong><Link href="/settings" onClick={event => event.currentTarget.closest('details')?.removeAttribute('open')}>Account settings</Link>
        <Link href="/profile" onClick={event => event.currentTarget.closest('details')?.removeAttribute('open')}>Local profile</Link></div>
    </details> : <Link className="cinema-button" href="/profile">Sign in</Link>}
  </header>;
}
