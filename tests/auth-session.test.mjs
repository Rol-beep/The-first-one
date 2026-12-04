import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
const load = createRequire(import.meta.url);
const root = path.resolve(import.meta.dirname, '..');
load.cache[load.resolve('server-only')] = { exports: {} };
load.extensions['.ts'] = (mod, file) => mod._compile(ts.transpileModule(readFileSync(file, 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
}).outputText, file);
let claims, failure, calls, refresh;
load.cache[path.join(root, 'lib/auth/server.ts')] = { exports: { createServerAuthClient: async () => ({ auth: { getClaims: async () => {
  calls++; return { data: claims ? { claims } : null, error: failure };
} } }) } };
load.cache[load.resolve('@supabase/ssr')] = { exports: { createServerClient: (_url, _key, options) => ({ auth: { getClaims: async () => {
  calls++;
  if (refresh) options.cookies.setAll([{ name: 'sb-auth', value: 'renewed', options: { path: '/', httpOnly: true } }], { 'Cache-Control': 'private, no-store' });
  return { data: claims ? { claims } : null, error: failure };
} } }) } };
process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://test.supabase.co';
process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_test';
const { getVerifiedUser, authenticated } = load('../lib/auth.ts');
const { proxy } = load('../proxy.ts');
const { authErrorMessage } = load('../lib/auth-errors.ts');
const { NextRequest } = load('next/server');
beforeEach(() => { claims = null; failure = null; calls = 0; refresh = false; });

test('only verified claims supply identity; forged cookie is not authentication', async () => {
  assert.equal(await authenticated(), false);
  claims = { sub: 'server-verified-id', email: 'ada@example.com' };
  assert.deepEqual(await getVerifiedUser(), { id: 'server-verified-id', email: 'ada@example.com' });
  failure = new Error('Invalid JWT signature');
  assert.equal(await getVerifiedUser(), null);
  assert.equal(calls, 3);
});
test('proxy redirects every private page and rejects API calls with 401, not a login HTML response', async () => {
  for (const pathname of ['/', '/history', '/profile', '/dashboard', '/upload']) {
    const response = await proxy(new NextRequest('https://chat.test' + pathname, { headers: { cookie: 'workshop_session=forged' } }));
    assert.equal(response.status, 307); assert.equal(new URL(response.headers.get('location')).pathname, '/login'); assert.equal(new URL(response.headers.get('location')).searchParams.get('next'), pathname);
  }
  const api = await proxy(new NextRequest('https://chat.test/api/agent', { method: 'POST' }));
  assert.equal(api.status, 401); assert.equal(api.headers.get('location'), null);
  assert.equal((await proxy(new NextRequest('https://chat.test/login'))).status, 200);
});
test('session refresh cookies survive redirects and remain private from caches', async () => {
  claims = { sub: 'verified', email: 'ada@example.com' }; refresh = true;
  const response = await proxy(new NextRequest('https://chat.test/login'));
  assert.equal(response.headers.get('location'), 'https://chat.test/');
  assert.equal(response.cookies.get('sb-auth').value, 'renewed');
  assert.equal(response.cookies.get('workshop_session'), undefined);
  assert.match(response.headers.get('cache-control'), /no-store/);
});
test('auth error codes have Polish messages for invalid credentials, duplicates and short passwords', () => {
  assert.match(authErrorMessage('invalid_credentials'), /e-mail lub hasło/);
  assert.match(authErrorMessage('user_already_exists'), /już istnieje/);
  assert.match(authErrorMessage('weak_password'), /8 znaków/);
  assert.doesNotMatch(authErrorMessage('provider private error'), /provider private error/);
});

test('return destinations reject external URLs and preserve internal paths and query strings', () => {
  const { safeReturnTo } = load('../lib/auth/return-to.ts');
  for (const value of ['https://evil.test', '//evil.test', '/\\evil.test', '/api/logout', '/login', '/%2f%2fevil.test', '/upload\n']) assert.equal(safeReturnTo(value), '/');
  assert.equal(safeReturnTo('/upload'), '/upload');
  assert.equal(safeReturnTo('/?conversation=123'), '/?conversation=123');
});
