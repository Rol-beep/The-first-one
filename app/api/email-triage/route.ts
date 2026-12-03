import { authenticated, sameOrigin } from '@/lib/auth';
import { triageRequestSchema, splitEmails } from '@/lib/email-triage';
import { analyzeEmailBatch } from '@/lib/email-triage-agent';
export const maxDuration = 300;
const headers = { 'Cache-Control': 'private, no-store' };
export async function POST(request: Request) {
  if (!await authenticated()) return new Response('Zaloguj się ponownie.', { status: 401, headers });
  if (!sameOrigin(request)) return new Response('Niedozwolone żądanie.', { status: 403, headers });
  let emails: string[];
  try {
    const body = triageRequestSchema.safeParse(await request.json());
    if (!body.success) return new Response('Wklej maile do pola tekstowego (najwyżej 160 000 znaków).', { status: 400, headers });
    emails = splitEmails(body.data.text);
  } catch (error) {
    return new Response(error instanceof SyntaxError ? 'Niepoprawne żądanie.' : error instanceof Error ? error.message : 'Niepoprawny tekst maili.', { status: 400, headers });
  }
  try {
    return Response.json({ results: await analyzeEmailBatch(emails, request.signal) }, { headers });
  } catch {
    return new Response('Nie udało się uruchomić analizy. Sprawdź konfigurację modelu na serwerze lub spróbuj ponownie za chwilę.', { status: 503, headers });
  }
}
