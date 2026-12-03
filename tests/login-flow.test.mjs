import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
const load = createRequire(import.meta.url), root = path.resolve(import.meta.dirname, '..');
load.extensions['.tsx'] = load.extensions['.ts'] = (mod, file) => mod._compile(ts.transpileModule(readFileSync(file, 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true, jsx: ts.JsxEmit.ReactJSX },
}).outputText, file);
const actualReact = load('react');
let state, refs, index, refIndex, calls, resolveAuth, destination;
load.cache[load.resolve('react')] = { exports: { ...actualReact,
  useState: initial => { const key = index++; if (!(key in state)) state[key] = initial; return [state[key], value => { state[key] = value; }]; },
  useRef: initial => { const key = refIndex++; return refs[key] ??= { current: initial }; },
} };
load.cache[path.join(root, 'lib/auth/browser.ts')] = { exports: { createBrowserAuthClient: () => ({ auth: {
  signInWithPassword: () => { calls++; return new Promise(resolve => { resolveAuth = resolve; }); },
  signUp: () => { calls++; return new Promise(resolve => { resolveAuth = resolve; }); },
} }) } };
const Module = load('node:module'), oldResolve = Module._resolveFilename;
Module._resolveFilename = function(request, ...args) { return oldResolve.call(this, request.startsWith('@/') ? path.join(root, request.slice(2)) : request, ...args); };
const LoginForm = load('../app/login/login-form.tsx').default;
Module._resolveFilename = oldResolve;
function nodes(value) { if (!value || typeof value !== 'object') return []; return [value, ...[value.props?.children].flat(Infinity).flatMap(nodes)]; }
const render = () => { index = refIndex = 0; return nodes(LoginForm({ configured: true, confirmationFailed: false, returnTo: '/upload' })); };
function credentials() { render().find(n => n.props?.id === 'email').props.onChange({ target: { value: 'test@example.com' } }); render().find(n => n.props?.id === 'password').props.onChange({ target: { value: 'test-pass-123' } }); }
beforeEach(() => { state = []; refs = []; calls = 0; destination = undefined; globalThis.window = { location: { origin: 'https://chat.test', replace: value => { destination = value; } } }; });

test('login locks duplicate submissions, shows Chwileczkę and navigates to the saved destination', async () => {
  credentials();
  const submit = render().find(n => n.type === 'form' && n.props.className === 'auth-form').props.onSubmit;
  const pending = submit({ preventDefault() {} });
  assert.equal(render().find(n => n.props?.type === 'submit' && n.props.className.includes('stan-naturalny-primary')).props.disabled, true);
  assert.equal(render().find(n => n.props?.type === 'submit' && n.props.className.includes('stan-naturalny-primary')).props.children, 'Chwileczkę…');
  await submit({ preventDefault() {} }); assert.equal(calls, 1);
  resolveAuth({ data: { session: {} }, error: null }); await pending;
  assert.equal(destination, '/upload');
});
test('signup locks the button and explains email confirmation when no session is issued', async () => {
  render().find(n => n.props?.role === 'tab' && n.props.children === 'Załóż konto').props.onClick(); credentials();
  const pending = render().find(n => n.type === 'form' && n.props.className === 'auth-form').props.onSubmit({ preventDefault() {} });
  assert.equal(render().find(n => n.props?.type === 'submit' && n.props.className.includes('stan-naturalny-primary')).props.children, 'Chwileczkę…');
  resolveAuth({ data: { session: null, user: { identities: [{}] } }, error: null }); await pending;
  assert.ok(render().some(n => n.props?.role === 'status' && n.props.children.includes('Sprawdź pocztę')));
  assert.equal(destination, undefined);
});
test('wrong password stays on login with a Polish error', async () => {
  credentials(); const pending = render().find(n => n.type === 'form' && n.props.className === 'auth-form').props.onSubmit({ preventDefault() {} });
  resolveAuth({ data: {}, error: { code: 'invalid_credentials' } }); await pending;
  assert.ok(render().some(n => n.props?.role === 'alert' && n.props.children.includes('Nieprawidłowy e-mail lub hasło')));
  assert.equal(destination, undefined);
});
