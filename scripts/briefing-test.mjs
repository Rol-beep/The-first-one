import { loadEnvFile } from 'node:process';
try { loadEnvFile('.env.local'); }
catch { console.error('Nie udało się wczytać .env.local. Uruchom skrypt w katalogu projektu.'); process.exit(1); }
if (!process.env.CRON_SECRET) { console.error('Brakuje zmiennej CRON_SECRET w .env.local.'); process.exit(1); }
if (/[^\x21-\x7e]/.test(process.env.CRON_SECRET)) { console.error('CRON_SECRET ma niepoprawny format: usuń spacje, końce linii i znaki spoza ASCII z wartości sekretu.'); process.exit(1); }
const production = process.argv.includes('--prod');
let endpoint;
try {
  if (production && !process.env.APP_URL) throw new Error();
  const base = new URL(production ? process.env.APP_URL : 'http://localhost:3000');
  if (production && (base.protocol !== 'https:' || base.username || base.password || base.search || base.hash || !['', '/'].includes(base.pathname))) throw new Error();
  endpoint = new URL('/api/cron/morning', base);
} catch { console.error('Dopisz poprawne APP_URL w .env.local: adres HTTPS aplikacji na Vercel, bez ścieżki, hasła i parametrów.'); process.exit(1); }
try {
  const response = await fetch(endpoint, { headers: { Authorization: 'Bearer ' + process.env.CRON_SECRET }, signal: AbortSignal.timeout(65000), redirect: 'manual' });
  console.log(`Status odpowiedzi: ${response.status}`);
  if (response.ok) { const result = await response.json(); console.log(result.message); console.log(JSON.stringify(result.summary)); console.log(`Status briefingu: ${result.status}`); console.log('Podsumowanie / opis błędu:'); console.log(result.content); console.log('Dane źródłowe (daty danych i godziny pobrania):'); console.log(JSON.stringify(result.sources, null, 2)); }
  else { console.error(await response.text()); process.exitCode = 1; }
} catch (error) {
  const code = error?.cause?.code;
  if (error?.name === 'TimeoutError' || error?.name === 'AbortError') console.error('Przekroczono czas oczekiwania na briefing. Serwer mógł rozpocząć pracę — sprawdź jego terminal przed ponowieniem.');
  else if (error instanceof SyntaxError) console.error('Serwer odpowiedział, ale wynik nie jest poprawnym JSON-em. Sprawdź komunikaty w terminalu serwera.');
  else if (production) console.error('Nie udało się połączyć z aplikacją na Vercel. Sprawdź APP_URL i dostępność wdrożenia.');
  else if (code === 'ECONNREFUSED' || error?.cause?.errors?.some(item => item.code === 'ECONNREFUSED')) console.error('Serwer na localhost:3000 nie jest uruchomiony. Otwórz drugi terminal, wykonaj npm run dev i pozostaw go otwarty. Następnie ponów npm run briefing:test.');
  else console.error('Nie udało się połączyć z localhost:3000. Sprawdź terminal serwera i połączenie lokalne.');
  process.exitCode = 1;
}
