export default function Loading() {
  return <main className="cinema-page" aria-busy="true">
    <span className="sr-only" role="status">Loading page</span>
    <div className="cinema-skeleton hero-skeleton" aria-hidden="true" />
    <div className="cinema-shelf" aria-hidden="true">
      {Array.from({ length: 6 }, (_, index) => <div key={index} className="cinema-skeleton poster-skeleton" />)}
    </div>
  </main>;
}
