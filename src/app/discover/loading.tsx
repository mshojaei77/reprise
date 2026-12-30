export default function DiscoverLoading() {
  return <main className="cinema-page discovery-page" aria-busy="true">
    <section className="discover-hero">
      <header className="page-heading discover-heading">
        <span className="eyebrow">Discover</span>
        <h1>Discover New Cinema</h1>
        <p>Explore movies, shows, and anime by mood, theme, style, or anything you’re curious about.</p>
      </header>
      <div className="cinema-skeleton discovery-search-skeleton" aria-hidden="true" />
    </section>
    <div className="cinema-row" aria-hidden="true">
      {['All', 'Movies', 'TV Series', 'Anime'].map(label => <span className="cinema-skeleton discovery-type-skeleton" key={label} />)}
    </div>
    <section className="discover-pending" aria-label="Updating discoveries">
      <div className="section-head"><div className="cinema-skeleton discover-heading-skeleton" aria-hidden="true" /></div>
      <div className="cinema-shelf" aria-hidden="true">
        {Array.from({ length: 4 }, (_, index) => <div key={index} className="cinema-skeleton poster-skeleton" />)}
      </div>
    </section>
  </main>;
}
