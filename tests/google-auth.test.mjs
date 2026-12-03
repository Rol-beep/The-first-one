import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
const load = createRequire(import.meta.url);
const root = path.resolve(import.meta.dirname, '..');
const Module = load('module');
const resolve = Module._resolveFilename;
Module._resolveFilename = function (name, ...args) { return resolve.call(this, name.startsWith('@/') ? path.join(root, name.slice(2)) : name, ...args); };
load.extensions['.ts'] = (mod, file) => mod._compile(ts.transpileModule(readFileSync(file, 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
}).outputText, file);
let oauthArguments, exchangeCalls = [], oauthFailure = false, exchangeFailure = false;
load.cache[path.join(root, 'lib/auth.ts')] = { exports: { sameOrigin: request => request.headers.get('origin') === new URL(request.url).origin } };
load.cache[path.join(root, 'lib/auth/server.ts')] = { exports: { createServerAuthClient: async () => ({ auth: {
  signInWithOAuth: async args => { oauthArguments = args; return { data: { url: 'https://project.supabase.co/auth/v1/authorize?provider=google' }, error: oauthFailure }; },
  getUser: async () => ({ data: { user: { app_metadata: { providers: ['email'] }, user_metadata: {}, email: 'test@example.com' } }, error: null }),
  exchangeCodeForSession: async code => { exchangeCalls.push(code); return { error: exchangeFailure }; },
} }) } };
load.cache[path.join(root, 'lib/supabase.ts')] = { exports: { fillMissingProfileName: async () => {} } };
const { POST } = load('../app/auth/google/route.ts');
const { GET } = load('../app/auth/callback/route.ts');
function start(next = '/upload', origin = 'https://chat.example') { return new Request('https://chat.example/auth/google', { method: 'POST', headers: { origin }, body: new URLSearchParams({ next }) }); }
test('Google starts on server and returns to current origin with an internal destination', async () => {
  const response = await POST(start());
  assert.equal(response.status, 303);
  assert.equal(oauthArguments.provider, 'google');
  assert.equal(oauthArguments.options.skipBrowserRedirect, true);
  assert.equal(oauthArguments.options.redirectTo, 'https://chat.example/auth/callback?next=%2Fupload&provider=google');
  assert.match(response.headers.get('location'), /^https:\/\/project.supabase.co/);
  await POST(start('//evil.example'));
  assert.equal(new URL(oauthArguments.options.redirectTo).searchParams.get('next'), '/');
});
test('cross-origin login start is rejected before contacting Supabase', async () => {
  oauthArguments = undefined;
  assert.equal((await POST(start('/', 'https://evil.example'))).status, 403);
  assert.equal(oauthArguments, undefined);
});
test('successful callback exchanges code then opens only safe internal paths', async () => {
  const response = await GET(new Request('https://chat.example/auth/callback?code=valid&next=%2Fhistory'));
  assert.equal(exchangeCalls.at(-1), 'valid');
  assert.equal(response.headers.get('location'), 'https://chat.example/history');
  assert.equal((await GET(new Request('https://chat.example/auth/callback?code=valid&next=https://evil.example'))).headers.get('location'), 'https://chat.example/');
});
test('provider cancellation, start failure and invalid code return to login without raw provider errors', async () => {
  exchangeCalls = [];
  const cancelled = await GET(new Request('https://chat.example/auth/callback?error=access_denied&error_description=private&next=%2Fupload'));
  const target = new URL(cancelled.headers.get('location'));
  assert.equal(target.pathname, '/login'); assert.equal(target.searchParams.get('oauth'), 'cancelled'); assert.equal(target.searchParams.get('next'), '/upload');
  assert.equal(exchangeCalls.length, 0); assert.ok(!target.toString().includes('private'));
  exchangeFailure = true;
  assert.equal(new URL((await GET(new Request('https://chat.example/auth/callback?code=invalid&provider=google'))).headers.get('location')).searchParams.get('oauth'), 'failed');
  oauthFailure = true;
  assert.equal(new URL((await POST(start())).headers.get('location')).searchParams.get('oauth'), 'failed');
});

const { accountDisplay } = load('../lib/auth/account-display.ts');
test('Google display uses confirmed metadata fields, validates photos and has an initial without a photo', () => {
  const google = { app_metadata: { providers: ['google'] }, email: 'r@example.com', user_metadata: { name: 'Roland Kuźniak', avatar_url: 'https://example.com/avatar.png' } };
  assert.equal(accountDisplay(google).firstName, 'Roland');
  assert.equal(accountDisplay(google).avatar, 'https://example.com/avatar.png');
  assert.equal(accountDisplay({ ...google, user_metadata: { name: 'Roland' } }).initial, 'R');
  assert.equal(accountDisplay({ ...google, user_metadata: { name: 'Roland', avatar_url: 'javascript:alert(1)' } }).avatar, null);
  assert.equal(accountDisplay({ ...google, app_metadata: { providers: ['email'] } }).name, null);
});
