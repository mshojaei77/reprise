import './globals.css'
import './cinema.css'
import { eq } from 'drizzle-orm';
import { CollectionNavigation } from '@/components/cinema/collection-navigation';
import { Brand, Navigation, SidebarCollapseButton, Topbar } from '@/components/cinema/topbar';
import { getDatabase } from '@/lib/db/connection';
import { profiles } from '@/lib/db/schema';
import { activeProfile } from '@/lib/local-session';
import { collectionList } from '@/lib/cinema/personal';
import { PanelResizeHandle } from '@/components/cinema/panel-resize-handle';
import { cookies } from 'next/headers';

export const metadata = {
  applicationName: 'Watchify', icons: { icon: '/icon.svg' },
  title: 'Watchify — Cinema, tuned to you.',
  description: 'A self-hosted personal cinema companion for tracking movies, TV, anime, and discovering what to watch next.',
  openGraph: {
    type: 'website',
    siteName: 'Watchify',
    title: 'Watchify — Cinema, tuned to you.',
    description: 'Discover your next favorite. Self-hosted cinematic tracking and personalized discovery.',
    images: [{
      url: 'https://raw.githubusercontent.com/mshojaei77/watchify/main/docs/assets/brand/watchify-social-preview.jpg',
      width: 1280,
      height: 640,
      alt: 'Watchify — Cinema, tuned to you.',
    }],
  },
  twitter: { card: 'summary_large_image', title: 'Watchify — Cinema, tuned to you.',
    description: 'Self-hosted cinematic tracking and personalized discovery.' },
}

export default async function RootLayout({
  children,
}: {
  children: React.ReactNode
}) {
  const profile = await activeProfile();
  const compact = (await cookies()).get('reprise_density')?.value === 'compact';
  const db = getDatabase();
  const [accounts, collections] = await Promise.all([
    profile && db ? db.select({ name: profiles.name }).from(profiles).where(eq(profiles.id, profile)) : Promise.resolve([]),
    profile ? collectionList(profile) : Promise.resolve([]),
  ]);
  const account = accounts[0];
  return (
    <html lang="en">
      <body data-density={compact ? 'compact' : undefined}><a className="cinema-skip" href="#content">Skip to content</a>
        <div className="cinema-shell"><aside className="cinema-sidebar"><Brand /><SidebarCollapseButton /><Navigation /><CollectionNavigation collections={collections} />
          <PanelResizeHandle selector=".cinema-shell" property="--sidebar-width" storageKey="watchify.sidebar.width"
            label="Resize navigation panel" initialWidth={240} minWidth={230} maxWidth={320} className="sidebar-resize-handle" />
        </aside>
          <div className="cinema-workspace"><Topbar account={account?.name} />
            <div className="cinema-content" id="content">{children}</div>
          </div>
        </div>
      </body>
    </html>
  )
}
