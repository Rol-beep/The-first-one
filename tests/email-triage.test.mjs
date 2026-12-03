import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
const load = createRequire(import.meta.url), root = path.resolve(import.meta.dirname, '..');
load.extensions['.ts'] = (mod, file) => mod._compile(ts.transpileModule(readFileSync(file, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText, file);
const { splitEmails, emailHeading, validateTriageOutput, processEmailBatch } = load('../lib/email-triage.ts');
const draft = 'Dziękujemy za wiadomość. Sprawa zostanie sprawdzona przez osobę odpowiedzialną za obsługę. Prosimy o doprecyzowanie, jakiej sprawy dotyczy pytanie.\nZespół obsługi';
const valid = { nadawca: 'Model cannot change sender', temat: 'Model cannot change title', kategoria: 'inne', priorytet: 'niski', uzasadnienie: 'Wiadomość nie zawiera pilnego terminu.', szkic: draft };
test('split only separator lines, handle CRLF, and enforce limits before model calls', () => {
  assert.deepEqual(splitEmails('Od: A\r\nTreść --- w zdaniu\r\n---\r\nOd: B'), ['Od: A\nTreść --- w zdaniu', 'Od: B']);
  assert.equal(splitEmails(Array(10).fill('Mail').join('\n---\n')).length, 10);
  assert.throws(() => splitEmails(Array(11).fill('Mail').join('\n---\n')), /10 maili/);
  assert.throws(() => splitEmails('a'.repeat(16001)), /16 000/);
  assert.throws(() => splitEmails(' \n---\n'), /co najmniej/);
});
test('strict categories, priorities, sentence count, signature and unsupported claims are validated', () => {
  const heading = emailHeading('Od: Marta <m@example.com>\nTemat: Warsztaty\nTreść');
  assert.equal(validateTriageOutput(valid, heading).nadawca, 'Marta <m@example.com>');
  assert.equal(validateTriageOutput(valid, heading).temat, 'Warsztaty');
  assert.doesNotThrow(() => validateTriageOutput({ ...valid, szkic: 'Dziękujemy za wiadomość. Sprawdzimy, czy przelew dotarł. Prosimy o wskazanie danych pozwalających odnaleźć płatność.\nZespół obsługi' }, heading));
  for (const patch of [{ kategoria: 'sales' }, { priorytet: 'normal' }, { extra: 'field' }, { szkic: 'Za krótko.\nZespół obsługi' }, { szkic: draft.replace('\nZespół obsługi', '') }, { uzasadnienie: 'Jedno zdanie. Drugie zdanie.' }, { szkic: 'Potwierdzamy otrzymanie wpłaty. Warsztaty kosztują 240 zł. Zwrot zostanie zrealizowany jutro.\nZespół obsługi' }]) assert.throws(() => validateTriageOutput({ ...valid, ...patch }, heading));
});
test('one failed mail and out-of-order completion do not affect remaining cards; one call per mail', async () => {
  const emails = ['Od: A\nTemat: A', 'Od: B\nTemat: B', 'Od: C\nTemat: C', 'Od: D\nTemat: D'];
  const calls = [];
  const cards = await processEmailBatch(emails, async email => {
    calls.push(email); if (email.includes('Od: B')) throw new Error('secret provider error');
    if (email.includes('Od: A')) await new Promise(resolve => setTimeout(resolve, 15));
    return valid;
  }, new AbortController().signal);
  assert.equal(calls.length, 4); assert.equal(new Set(calls).size, 4);
  assert.deepEqual(cards.map(c => c.status), ['ok', 'error', 'ok', 'ok']);
  assert.deepEqual(cards.map(c => c.index), [0, 1, 2, 3]);
  assert.equal(cards[2].result.temat, 'C'); assert.ok(!cards[1].error.includes('secret'));
});
const Module = load('module'), oldResolve = Module._resolveFilename;
Module._resolveFilename = function(name, ...args) { return oldResolve.call(this, name.startsWith('@/') ? path.join(root, name.slice(2)) : name, ...args); };
let signedIn = false, batchCalls = 0;
load.cache[path.join(root, 'lib/auth.ts')] = { exports: { authenticated: async () => signedIn, sameOrigin: request => request.headers.get('origin') === new URL(request.url).origin } };
load.cache[path.join(root, 'lib/email-triage-agent.ts')] = { exports: { analyzeEmailBatch: async () => { batchCalls++; return []; } } };
const { POST } = load('../app/api/email-triage/route.ts');
test('endpoint verifies session before model or body, rejects cross-origin and over-limit requests', async () => {
  assert.equal((await POST(new Request('https://chat.test/api/email-triage', { method: 'POST', body: 'invalid json' }))).status, 401);
  signedIn = true;
  assert.equal((await POST(new Request('https://chat.test/api/email-triage', { method: 'POST' }))).status, 403);
  const response = await POST(new Request('https://chat.test/api/email-triage', { method: 'POST', headers: { origin: 'https://chat.test', 'Content-Type': 'application/json' }, body: JSON.stringify({ text: Array(11).fill('mail').join('\n---\n') }) }));
  assert.equal(response.status, 400); assert.equal(batchCalls, 0);
});

const { groundTriage, needsBusinessKnowledge } = load('../lib/email-triage-knowledge.ts');
const { sortTriageCards, summarizeTriage } = load('../lib/email-triage.ts');
const fragment = { sourceId: 'K1', title: 'Cennik warsztatów', content: 'Warsztaty kosztują 240 zł. Terminy ustalamy indywidualnie.', similarity: .8 };
test('only an exact used quote from a retrieved source can support a price; partial gaps remain visible', () => {
  const quote = 'Warsztaty kosztują 240 zł.';
  const output = { ...valid, szkic: 'Dziękujemy za wiadomość. ' + quote + ' Pozostałe szczegóły zostaną sprawdzone.\nZespół obsługi', zrodla: [{ sourceId: 'K1', cytat: quote }], braki: ['zasady faktury dla firmy'] };
  const result = groundTriage({ output, fragments: [fragment], required: true }, emailHeading('Od: Marta\nTemat: Cena'));
  assert.ok(result.szkic.includes('240 zł')); assert.ok(result.szkic.includes('[DO UZUPEŁNIENIA: zasady faktury dla firmy]'));
  assert.deepEqual(result.sources, [{ sourceId: 'K1', title: 'Cennik warsztatów' }]);
  assert.throws(() => groundTriage({ output, fragments: [], required: true }, emailHeading('mail')), /źródła/);
  assert.throws(() => groundTriage({ output, fragments: [{ ...fragment, similarity: .1 }], required: true }, emailHeading('mail')), /źródła/);
  assert.throws(() => groundTriage({ output: { ...output, zrodla: [{ sourceId: 'K1', cytat: 'Cena wynosi 99 zł.' }] }, fragments: [fragment], required: true }, emailHeading('mail')), /źródła/);
});
test('no matching answer gets a marker and no fake source; unused matches are not cited', () => {
  const output = { ...valid, zrodla: [], braki: [] };
  for (const fragments of [[], [fragment]]) {
    const result = groundTriage({ output, fragments, required: true }, emailHeading('mail'));
    assert.match(result.szkic, /\[DO UZUPEŁNIENIA:/); assert.deepEqual(result.sources, []);
  }
  assert.equal(needsBusinessKnowledge('Czy wystawiacie fakturę i ile to kosztuje?'), true);
});
test('priorities sort stably, preserve original mail numbers, and errors do not receive guessed priorities', () => {
  const ok = (index, priorytet) => ({ status: 'ok', index, result: { ...valid, priorytet, sources: [] } });
  const cards = [ok(0, 'niski'), ok(1, 'wysoki'), ok(2, 'średni'), ok(3, 'wysoki'), { status: 'error', index: 4, nadawca: 'A', temat: 'B', error: 'Błąd' }];
  assert.deepEqual(sortTriageCards(cards).map(card => card.index), [1, 3, 2, 0, 4]);
  assert.deepEqual(summarizeTriage(cards), { wysoki: 2, 'średni': 1, niski: 1, errors: 1 });
});
