import type { NextConfig } from "next";

const tmdbImageBase = new URL(process.env.TMDB_IMAGE_BASE_URL || 'https://image.tmdb.org/t/p');

const nextConfig: NextConfig = {
  output: 'standalone',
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
