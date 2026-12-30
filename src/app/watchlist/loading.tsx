export default function WatchlistLoading() {
  return <main className="cinema-page queue-screen" aria-busy="true">
    <div className="cinema-stack">
      <header className="page-heading"><h1>My Watchlist</h1><div className="cinema-skeleton library-summary-skeleton" aria-hidden="true" /></header>
      <div className="cinema-row library-toolbar-skeleton" aria-hidden="true">
        <span className="cinema-skeleton" /><span className="cinema-skeleton" /><span className="cinema-skeleton" />
      </div>
      <div className="cinema-grid" aria-hidden="true">{Array.from({ length: 6 }, (_, index) => <article className="cinema-card poster-card" key={index}>
        <div className="cinema-card-artwork cinema-skeleton" />
        <div className="cinema-card-copy"><span className="cinema-skeleton" /><span className="cinema-skeleton" /></div>
      </article>)}</div>
    </div>
  </main>;
}
