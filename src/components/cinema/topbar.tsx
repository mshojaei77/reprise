'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useRef } from 'react';
import { FiBookOpen, FiBookmark, FiCalendar, FiCompass, FiFilm, FiHome, FiMenu, FiPlus, FiRepeat, FiSearch, FiSettings, FiStar, FiBarChart2 } from 'react-icons/fi';

const links = [
  ['/', 'Home', FiHome], ['/discover', 'Discover', FiCompass], ['/rewatches', 'Rewatch', FiRepeat],
  ['/library', 'Library', FiFilm], ['/diary', 'Diary', FiBookOpen], ['/watchlist', 'Watchlist', FiBookmark],
  ['/taste', 'Taste Profile', FiStar], ['/statistics', 'Statistics', FiBarChart2], ['/calendar', 'TV Calendar', FiCalendar],
  ['/settings', 'Settings', FiSettings],
] as const;

export function Navigation({ compact = false }: { compact?: boolean }) {
  const pathname = usePathname();
  return <nav className={compact ? 'mobile-links' : 'side-links'} aria-label="Main navigation">
    {links.map(([href, label, Icon]) => {
      const active = pathname === href || (href !== '/' && pathname.startsWith(`${href}/`));
      return <Link key={href} href={href} aria-current={active ? 'page' : undefined}
        onClick={event => event.currentTarget.closest('details')?.removeAttribute('open')}>
        <Icon aria-hidden="true" /><span>{label}</span>
      </Link>;
    })}
  </nav>;
}

export function Brand() {
  return <Link className="cinema-brand" href="/"><span><FiFilm aria-hidden="true" />reprise</span>
    <small>Worth a second time.</small></Link>;
}

export function Topbar({ account }: { account?: string }) {
  const search = useRef<HTMLInputElement>(null);
  const shortcutHint = useRef<HTMLElement>(null);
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
  return <header className="cinema-topbar">
    <details className="mobile-menu"><summary aria-label="Navigation"><FiMenu /></summary><Navigation compact /></details>
    <form action="/discover" role="search" className="global-search">
      <FiSearch aria-hidden="true" />
      <input ref={search} name="q" maxLength={200} aria-label="Search the catalog" placeholder="Search titles, people, genres…" />
      <kbd ref={shortcutHint} aria-hidden="true" />
    </form>
    <Link href={account ? '/quick-add' : '/profile'} className="cinema-button primary quick-link"><FiPlus aria-hidden="true" /> Quick Add</Link>
    {account ? <details className="account-menu">
      <summary aria-label={`Account: ${account}`} className="account-avatar">{account.charAt(0).toUpperCase()}</summary>
      <div><strong>{account}</strong><Link href="/settings" onClick={event => event.currentTarget.closest('details')?.removeAttribute('open')}>Account settings</Link>
        <Link href="/profile" onClick={event => event.currentTarget.closest('details')?.removeAttribute('open')}>Local profile</Link></div>
    </details> : <Link className="cinema-button" href="/profile">Sign in</Link>}
  </header>;
}
