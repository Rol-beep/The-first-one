import { authenticated, sameOrigin } from '@/lib/auth';
import { missionInput } from '@/lib/missions';
import { runMission, MissionRunError } from '@/lib/mission-agent';
export const maxDuration = 60;
const headers = { 'Cache-Control': 'private, no-store' };
export async function POST(request: Request) {
  if (!await authenticated()) return new Response('Zaloguj się ponownie.', { status: 401, headers });
  if (!sameOrigin(request)) return new Response('Niedozwolone żądanie.', { status: 403, headers });
  let input;
  try { input = missionInput(await request.json()); }
  catch (error) { return new Response(error instanceof Error && error.name !== 'ZodError' && error.name !== 'SyntaxError' ? error.message : 'Sprawdź wybraną misję i wypełnij jej pola.', { status: 400, headers }); }
  try { return Response.json({ ...await runMission(input.mission, input.values, request.signal), completedAt: new Date().toISOString() }, { headers }); }
  catch (error) {
    return new Response(error instanceof MissionRunError ? error.message : 'Nie udało się ukończyć misji. Wyszukiwanie lub model nie odpowiedziały poprawnie albo upłynął limit minuty. Spróbuj ponownie lub doprecyzuj temat.', { status: 503, headers });
  }
}
