import './globals.css'
import './cinema.css'
import { eq } from 'drizzle-orm';
import { Brand, Navigation, Topbar } from '@/components/cinema/topbar';
import { getDatabase } from '@/lib/db/connection';
import { profiles } from '@/lib/db/schema';
import { activeProfile } from '@/lib/local-session';
import { cookies } from 'next/headers';

export const metadata = {
  title: 'Reprise — Movies & TV',
  description: 'Explore movies and TV series and find something worth revisiting.',
}

export default async function RootLayout({
  children,
}: {
  children: React.ReactNode
}) {
  const profile = await activeProfile();
  const compact = (await cookies()).get('reprise_density')?.value === 'compact';
  const db = getDatabase();
  const [account] = profile && db ? await db.select({ name: profiles.name }).from(profiles)
    .where(eq(profiles.id, profile)) : [];
  return (
    <html lang="en">
      <body data-density={compact ? 'compact' : undefined}><a className="cinema-skip" href="#content">Skip to content</a>
        <div className="cinema-shell"><aside className="cinema-sidebar"><Brand /><Navigation /></aside>
          <div className="cinema-workspace"><Topbar account={account?.name} />
            <div className="cinema-content" id="content">{children}</div>
          </div>
        </div>
      </body>
    </html>
  )
}
