'use client';

export default function ErrorPage({ reset }: { reset: () => void }) {
  return <main className="cinema-page"><section className="cinema-panel">
    <h1>This page is unavailable</h1><p role="alert">Watchify couldn’t load this page. Try again in a moment.</p>
    <button className="cinema-button primary" onClick={reset}>Try again</button>
  </section></main>;
}
