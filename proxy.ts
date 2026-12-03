import { createServerClient } from '@supabase/ssr';
import { NextResponse, type NextRequest } from 'next/server';
import { authConfig, authConfigured } from './lib/auth/config';
import { safeReturnTo, loginDestination } from './lib/auth/return-to';

export async function proxy(request: NextRequest) {
  // Automation owns its Authorization check; all other APIs still require a session.
  if (['/api/cron/morning', '/api/webhook'].includes(request.nextUrl.pathname)) return NextResponse.next({ headers: { 'Cache-Control': 'private, no-store' } });
  let response = NextResponse.next({ request });
  let signedIn = false;
  const refreshHeaders: Record<string, string> = {};
  if (authConfigured()) {
    const { url, key } = authConfig();
    const supabase = createServerClient(url, key, {
      cookies: {
        getAll: () => request.cookies.getAll(),
        setAll(cookiesToSet, headers) {
          cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
          const previous = response.cookies.getAll();
          response = NextResponse.next({ request });
          previous.forEach(cookie => response.cookies.set(cookie));
          cookiesToSet.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
          Object.assign(refreshHeaders, headers);
          Object.entries(headers).forEach(([name, value]) => response.headers.set(name, value));
        },
      },
    });
    try {
      const { data, error } = await supabase.auth.getClaims();
      signedIn = !error && typeof data?.claims.sub === 'string' && typeof data?.claims.email === 'string';
    } catch { signedIn = false; }
  }
  const pathname = request.nextUrl.pathname;
  let target: NextResponse | undefined;
  if (!signedIn && pathname.startsWith('/api/')) {
    target = new NextResponse('Zaloguj się ponownie.', { status: 401 });
  } else if (!signedIn && pathname !== '/login' && pathname !== '/auth/callback' && pathname !== '/auth/google') {
    target = NextResponse.redirect(new URL(loginDestination(pathname + request.nextUrl.search), request.url));
  } else if (signedIn && pathname === '/login') {
    target = NextResponse.redirect(new URL(safeReturnTo(request.nextUrl.searchParams.get('next')), request.url));
  }
  if (target) {
    response.cookies.getAll().forEach(cookie => target!.cookies.set(cookie));
    response = target;
  }
  Object.entries(refreshHeaders).forEach(([name, value]) => response.headers.set(name, value));
  response.headers.set('Cache-Control', 'private, no-store');
  return response;
}
export const config = { matcher: ['/((?!_next/static|_next/image|favicon.ico|stan-naturalny-logo.svg|stan-naturalny-symbol.svg).*)'] };
