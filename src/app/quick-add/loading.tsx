export default function QuickAddLoading() {
  return <main className="cinema-page quick-screen" aria-busy="true">
    <header className="page-heading"><h1>Quick Add</h1><p>Review one title at a time.</p></header>
    <section className="quick-deck quick-deck-skeleton" aria-hidden="true">
      <div className="cinema-skeleton quick-card-art-skeleton" />
      <div className="cinema-stack">
        <div className="cinema-skeleton quick-title-skeleton" />
        <div className="cinema-skeleton quick-copy-skeleton" />
        <div className="cinema-row"><span className="cinema-skeleton quick-action-skeleton" />
          <span className="cinema-skeleton quick-action-skeleton" /><span className="cinema-skeleton quick-action-skeleton" /></div>
      </div>
    </section>
  </main>;
}
