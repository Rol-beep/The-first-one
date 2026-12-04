import { cookies } from 'next/headers';
import { authenticated, sameOrigin } from '@/lib/auth';
import { createServerAuthClient } from '@/lib/auth/server';
import { cookieOptions } from '@/lib/conversation-session';
export async function POST(request: Request) {
  if (!await authenticated()) return new Response('Zaloguj się ponownie.', { status: 401 });
  if (!sameOrigin(request)) return new Response('Niedozwolone żądanie.', { status: 403 });
  try {
  const { error } = await (await createServerAuthClient()).auth.signOut();
  if (error) return new Response('Nie udało się wylogować. Spróbuj ponownie.', { status: 503 });
  const store = await cookies();
  store.set('active_conversation', '', { ...cookieOptions, maxAge: 0 });
  store.set('workshop_session', '', { ...cookieOptions, maxAge: 0 });
  return new Response(null, { status: 303, headers: { Location: '/login', 'Cache-Control': 'private, no-store', 'Clear-Site-Data': '"cache"' } });
  } catch { return new Response('Nie udało się wylogować. Sprawdź połączenie i spróbuj ponownie.', { status: 503 }); }
}
