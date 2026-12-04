import 'server-only';
import { createServerAuthClient } from './auth/server';
import { authConfigured } from './auth/config';
// Verify independently for each server call, including Route Handlers; no render-cache dependency.
// getClaims verifies the JWT; cookie contents and getSession are never authorization.
export async function getVerifiedUser() {
  if (!authConfigured()) return null;
  try {
    const { data, error } = await (await createServerAuthClient()).auth.getClaims();
    const claims = data?.claims;
    if (error || !claims || typeof claims.sub !== 'string' || typeof claims.email !== 'string') return null;
    return { id: claims.sub, email: claims.email };
  } catch { return null; }
}
export async function authenticated() { return Boolean(await getVerifiedUser()); }
export function sameOrigin(request: Request) { return request.headers.get('origin') === new URL(request.url).origin; }
