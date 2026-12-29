import { NextResponse, type NextRequest } from 'next/server';
import { isOffline } from '@/lib/offline';

export function proxy(request: NextRequest) {
  if (!isOffline()) return NextResponse.next();

  const { pathname } = request.nextUrl;
  if (pathname === '/provider') return NextResponse.redirect(new URL('/settings?section=integrations', request.url));
  if (pathname.startsWith('/api/tmdb') || pathname === '/_next/image') {
    return NextResponse.json({ error: 'External integrations are disabled in offline mode.' }, { status: 503 });
  }
  if (pathname.startsWith('/movie/') || pathname.startsWith('/tv/')) {
    return NextResponse.redirect(new URL('/catalog', request.url));
  }

  const response = NextResponse.next();
  response.headers.set('Content-Security-Policy', [
    "default-src 'self'",
    "script-src 'self' 'unsafe-inline'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "connect-src 'self'",
    "frame-src 'none'",
    "frame-ancestors 'none'",
    "base-uri 'self'",
    "form-action 'self'",
  ].join('; '));
  return response;
}

export const config = {
  matcher: ['/((?!_next/static).*)'],
};
