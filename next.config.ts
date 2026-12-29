import type { NextConfig } from "next";

const tmdbImageBase = new URL(process.env.TMDB_IMAGE_BASE_URL || 'https://image.tmdb.org/t/p');

const nextConfig: NextConfig = {
  output: 'standalone',
  async redirects() {
    return [
      { source: '/cinema/mixes', destination: '/discover?view=mixes', permanent: false },
      { source: '/cinema/weekly', destination: '/discover?view=weekly', permanent: false },
      { source: '/cinema/tonight', destination: '/', permanent: false },
      { source: '/cinema/radio', destination: '/discover?view=radio', permanent: false },
      { source: '/cinema/radar', destination: '/discover?view=premieres', permanent: false },
      { source: '/cinema/creators', destination: '/discover?view=creators', permanent: false },
      { source: '/cinema/smart', destination: '/watchlist', permanent: false },
      { source: '/cinema/replay', destination: '/statistics?view=replay', permanent: false },
      { source: '/cinema/curator', destination: '/discover', permanent: false },
      { source: '/cinema/:mode', destination: '/discover', permanent: false },
      { source: '/calendar', destination: '/diary?view=calendar', permanent: false },
      { source: '/catalog', destination: '/discover?browse=1', permanent: false },
      { source: '/provider', destination: '/settings?section=integrations', permanent: false },
      { source: '/history-import', destination: '/settings?section=history-import', permanent: false },
      { source: '/taste/refine', destination: '/taste?edit=1', permanent: false },
    ];
  },
  images: {
    remotePatterns: [
      {
        protocol: tmdbImageBase.protocol.slice(0, -1) as 'http' | 'https',
        hostname: tmdbImageBase.hostname,
        port: tmdbImageBase.port,
        pathname: `${tmdbImageBase.pathname.replace(/\/+$/, '')}/**`,
      },
    ],
  },
};

export default nextConfig;
