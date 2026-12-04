import { timingSafeEqual } from 'node:crypto';
import { createMorningBriefing, BriefingError } from '@/lib/morning-briefing';
export const maxDuration = 60;
const headers = { 'Cache-Control': 'private, no-store' };
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return new Response('Brakuje zmiennej CRON_SECRET na serwerze.', { status: 401, headers });
  const received = Buffer.from(request.headers.get('authorization') || '');
  const expected = Buffer.from('Bearer ' + secret);
  if (received.length !== expected.length || !timingSafeEqual(received, expected)) return new Response('Nieprawidłowy sekret automatyzacji.', { status: 401, headers });
  try {
    const result = await createMorningBriefing(request.headers.has('x-vercel-cron-schedule') ? 'cron' : 'ręcznie', request.signal);
    console.info('morning-briefing', { ...result.summary, alreadyExists: result.alreadyExists });
    return Response.json(result, { headers });
  }
  catch (error) { return new Response(error instanceof BriefingError ? error.message : 'Nie udało się utworzyć briefingu. Sprawdź dostępność źródeł i modelu, a następnie spróbuj ponownie.', { status: 503, headers }); }
}
