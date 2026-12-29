import Link from 'next/link';
import { Hero } from '@/components/cinema/ui';

export default function NotFound() {
  return <main className="cinema-page"><Hero title="Title or page not found">
    <p>It may have moved, or it may not be in this catalog.</p>
    <Link className="cinema-button primary" href="/discover">Return to Discover</Link>
  </Hero></main>;
}
