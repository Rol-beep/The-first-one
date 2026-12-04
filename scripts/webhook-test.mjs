import { loadEnvFile } from 'node:process';
try { loadEnvFile('.env.local'); }
catch { console.error('Nie udało się wczytać .env.local. Uruchom skrypt w katalogu projektu.'); process.exit(1); }
const secret = process.env.WEBHOOK_SECRET;
if (!secret || /[^\x21-\x7e]/.test(secret)) { console.error('Ustaw poprawne WEBHOOK_SECRET w .env.local (bez spacji i końców linii).'); process.exit(1); }
const event = { event_id: 'evt-101', type: 'nowa_opinia', data: { klient: 'Irena Sowa', ocena: 2, tresc: 'Kurs był ciekawy, ale kubek pękł po tygodniu i nikt nie odpisał na moją reklamację.' } };
const badSecret = process.argv.includes('--bad-secret');
const badData = process.argv.includes('--bad-data');
const expectedStatus = badSecret ? 401 : badData ? 400 : 201;
if (badData) delete event.type;
try {
  const response = await fetch('http://localhost:3000/api/webhook', {
    method: 'POST', headers: { Authorization: 'Bearer ' + (badSecret ? secret + '-invalid-test' : secret), 'Content-Type': 'application/json' },
    body: JSON.stringify(event), signal: AbortSignal.timeout(65000), redirect: 'manual',
  });
  console.log(`Status odpowiedzi: ${response.status}`);
  if (response.ok) { const result = await response.json(); console.log(JSON.stringify(result.summary)); console.log(result.content); }
  else console.log(await response.text());
  if (response.status !== expectedStatus) { console.error(`Oczekiwano statusu ${expectedStatus}.`); process.exitCode = 1; }
} catch {
  console.error('Serwer nie odpowiada lub upłynął limit czasu. Uruchom npm run dev w drugim terminalu. Przed ponowieniem sprawdź historię /briefings — notatka mogła zostać zapisana.');
  process.exitCode = 1;
}
