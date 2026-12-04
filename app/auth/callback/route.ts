import { accountDisplay } from '@/lib/auth/account-display';
import { fillMissingProfileName } from '@/lib/supabase';
import { NextResponse } from 'next/server';
import { safeReturnTo, loginDestination } from '@/lib/auth/return-to';
import { createServerAuthClient } from '@/lib/auth/server';
export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const code = params.get('code');
  const next = safeReturnTo(params.get('next'));
  if (code && !params.has('error')) {
    try {
      const client = await createServerAuthClient();
      const { error } = await client.auth.exchangeCodeForSession(code);
      if (!error) {
        const { data, error: userError } = await client.auth.getUser();
        if (userError || !data.user) throw new Error('Invalid session');
        const { firstName } = accountDisplay(data.user);
        if (firstName) await fillMissingProfileName(firstName);
        return NextResponse.redirect(new URL(next, request.url));
      }
    } catch { /* Return a safe Polish message, without provider details. */ }
  }
  const failure = params.get('error') === 'access_denied' ? 'oauth=cancelled'
    : params.get('provider') === 'google' || params.has('error') ? 'oauth=failed' : 'confirmation=failed';
  return NextResponse.redirect(new URL(loginDestination(next) + '&' + failure, request.url));
}
