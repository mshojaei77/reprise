export default function TasteLoading() {
  return <main className="cinema-page" aria-busy="true">
    <header className="sr-only"><span>Your cinematic identity</span><h1>Cinema DNA</h1></header>
    <div className="cinema-skeleton hero-skeleton" role="status" aria-label="Loading core interests" />
  </main>;
}
