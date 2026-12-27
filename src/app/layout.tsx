import './globals.css'

export const metadata = {
  title: 'Pirate Play - Trending Movies & TV Shows',
  description: 'Discover trending movies and TV shows from TMDB',
}

export default function RootLayout({
  children,
}: {
  children: React.ReactNode
}) {
  return (
    <html lang="en">
      <body className="bg-gray-900 text-white">{children}</body>
    </html>
  )
}
