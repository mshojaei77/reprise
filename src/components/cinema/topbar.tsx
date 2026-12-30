'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useRef, useSyncExternalStore, type FormEvent } from 'react';
import { FiArrowLeft, FiArrowRight, FiBookmark, FiChevronLeft, FiCompass, FiFilm, FiCalendar, FiRotateCcw, FiPlusSquare, FiBarChart, FiHome, FiMenu, FiPlus, FiSearch, FiSettings, FiStar } from 'react-icons/fi';

const links = [
  ['/', 'Home', FiHome], ['/discover', 'Discover', FiCompass], ['/quick-add', 'Quick Add', FiPlusSquare],
  ['/library', 'Library', FiFilm], ['/watchlist', 'Watchlist', FiBookmark], ['/rewatches', 'Rewatch', FiRotateCcw],
  ['/taste', 'Cinema DNA', FiStar], ['/diary', 'Diary', FiCalendar], ['/statistics', 'Statistics', FiBarChart],
  ['/settings', 'Settings', FiSettings],
] as const;

const prefetched = new Set<string>();
let prefetchWindowStart = 0;
let prefetchWindowCount = 0;
function prefetchOnIntent(router: ReturnType<typeof useRouter>, href: string, kind: 'auto' | 'shell' = 'auto') {
  const now = Date.now();
  if (now - prefetchWindowStart >= 5000) {
    prefetchWindowStart = now;
    prefetchWindowCount = 0;
  }
  if (prefetched.has(href) || prefetchWindowCount >= 6) return;
  prefetched.add(href);
  prefetchWindowCount += 1;
  router.prefetch(href, { kind });
  if (prefetched.size > 24) prefetched.delete(prefetched.values().next().value!);
}

export function Navigation({ compact = false }: { compact?: boolean }) {
  const pathname = usePathname();
  const router = useRouter();
  return <nav className={compact ? 'mobile-links' : 'side-links'} aria-label="Main navigation">
    {links.map(([href, label, Icon]) => {
      const active = pathname === href || (href !== '/' && pathname.startsWith(`${href}/`));
      const prefetchable = href !== '/';
      const shellPrefetch = ['/discover', '/library', '/watchlist', '/taste'].includes(href);
      return <Link key={href} href={href} aria-current={active ? 'page' : undefined}
        prefetch={false}
        onMouseEnter={() => { if (prefetchable) prefetchOnIntent(router, href, shellPrefetch ? 'shell' : 'auto'); }}
        onFocus={() => { if (prefetchable) prefetchOnIntent(router, href, shellPrefetch ? 'shell' : 'auto'); }}
        onClick={event => {
          prefetched.delete(href);
          event.currentTarget.closest('details')?.removeAttribute('open');
        }}>
        <Icon aria-hidden="true" /><span>{label}</span>
      </Link>;
    })}
  </nav>;
}

export function Brand() {
  return <Link className="cinema-brand" href="/"><span><svg viewBox="0 0 40 40" aria-hidden="true"><path fill="currentColor" d="M1 7h8l6 17 5-12 5 12 6-17h8L28 35h-6l-2-6-2 6h-6Z"/></svg><span>Watchify</span></span>
    <small>Cinema, tuned to you.</small></Link>;
}

function readSidebarPreference() {
  return localStorage.getItem('watchify.sidebar.collapsed') === 'true';
}

function subscribeSidebarPreference(onChange: () => void) {
  window.addEventListener('storage', onChange);
  window.addEventListener('watchify-sidebar-preference', onChange);
  return () => {
    window.removeEventListener('storage', onChange);
    window.removeEventListener('watchify-sidebar-preference', onChange);
  };
}

export function SidebarCollapseButton() {
  const collapsed = useSyncExternalStore(subscribeSidebarPreference, readSidebarPreference, () => false);
  function toggle() {
    const next = !collapsed;
    localStorage.setItem('watchify.sidebar.collapsed', String(next));
    document.documentElement.dataset.sidebarCollapsed = String(next);
    window.dispatchEvent(new Event('watchify-sidebar-preference'));
  }
  return <button type="button" className="sidebar-collapse-button" onClick={toggle}
    aria-label={collapsed ? 'Expand navigation' : 'Collapse navigation'} aria-pressed={collapsed}
    title={collapsed ? 'Expand navigation' : 'Collapse navigation'}>
    {collapsed ? <FiArrowRight aria-hidden="true" /> : <FiChevronLeft aria-hidden="true" />}
  </button>;
}

function HistoryControls() {
  const router = useRouter();
  return <div className="cinema-history-controls" role="group" aria-label="Page navigation">
    <button type="button" aria-label="Go back" title="Go back" onClick={() => router.back()}><FiArrowLeft aria-hidden="true" /></button>
    <button type="button" aria-label="Go forward" title="Go forward" onClick={() => window.history.forward()}><FiArrowRight aria-hidden="true" /></button>
    <Link href="/" aria-label="Go to Home" title="Home"><FiHome aria-hidden="true" /></Link>
  </div>;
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
    <HistoryControls />
    <form onSubmit={submitSearch} role="search" className="global-search">
      <FiSearch aria-hidden="true" />
      <input ref={search} name="q" maxLength={200} aria-label="Search the catalog" placeholder="Search for movies, TV shows, people, genres…" />
      <kbd ref={shortcutHint} aria-hidden="true" />
    </form>
    <Link href={account ? '/quick-add' : '/profile'} prefetch={Boolean(account)}
      onMouseEnter={() => prefetchOnIntent(router, account ? '/quick-add' : '/profile')}
      aria-label={account ? 'Quick Add' : 'Sign in'} title={account ? 'Quick Add' : 'Sign in'} className="cinema-button primary quick-link"><FiPlus aria-hidden="true" /> Quick Add</Link>
    {account ? <details className="account-menu">
      <summary aria-label={`Account: ${account}`} className="account-avatar">{account.charAt(0).toUpperCase()}</summary>
      <div><strong>{account}</strong><Link href="/settings" onClick={event => event.currentTarget.closest('details')?.removeAttribute('open')}>Account settings</Link>
        <Link href="/profile" onClick={event => event.currentTarget.closest('details')?.removeAttribute('open')}>Local profile</Link></div>
    </details> : <Link className="cinema-button" href="/profile">Sign in</Link>}
  </header>;
}
