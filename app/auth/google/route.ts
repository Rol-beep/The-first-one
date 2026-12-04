import { NextResponse } from 'next/server';
import { sameOrigin } from '@/lib/auth';
import { createServerAuthClient } from '@/lib/auth/server';
import { loginDestination, safeReturnTo } from '@/lib/auth/return-to';

export async function POST(request: Request) {
  if (!sameOrigin(request)) return new Response('Niedozwolone żądanie.', { status: 403 });
  let next = '/';
  try {
    next = safeReturnTo((await request.formData()).get('next'));
    const callback = new URL('/auth/callback', request.url);
    callback.searchParams.set('next', next);
    callback.searchParams.set('provider', 'google');
    const { data, error } = await (await createServerAuthClient()).auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo: callback.toString(), skipBrowserRedirect: true },
    });
    if (!error && data.url) return NextResponse.redirect(data.url, { status: 303 });
  } catch { /* Never expose provider errors or configuration values. */ }
  return NextResponse.redirect(new URL(loginDestination(next) + '&oauth=failed', request.url), { status: 303 });
}
