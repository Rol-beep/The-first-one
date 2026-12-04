import { z } from 'zod';

export const triageRequestSchema = z.object({ text: z.string().trim().min(1, 'Wklej co najmniej jeden mail.').max(160000, 'Wklej najwyżej 160 000 znaków.') }).strict();
export const triageOutputSchema = z.object({
  nadawca: z.string().trim().min(1).max(500),
  temat: z.string().trim().min(1).max(500),
  kategoria: z.enum(['oferta i ceny', 'problem techniczny', 'płatności', 'reklamacja', 'inne']),
  priorytet: z.enum(['wysoki', 'średni', 'niski']),
  uzasadnienie: z.string().trim().min(1).max(600),
  szkic: z.string().trim().min(1).max(4000),
}).strict();
const triageSourceSchema = z.object({ sourceId: z.string(), title: z.string() }).strict();
export type TriageOutput = z.infer<typeof triageOutputSchema> & { sources?: z.infer<typeof triageSourceSchema>[] };
export const triageCardSchema = z.discriminatedUnion('status', [
  z.object({ status: z.literal('ok'), index: z.number().int().nonnegative(), result: triageOutputSchema.extend({ sources: z.array(triageSourceSchema).default([]) }) }).strict(),
  z.object({ status: z.literal('error'), index: z.number().int().nonnegative(), nadawca: z.string(), temat: z.string(), error: z.string() }).strict(),
]);
export const triageResponseSchema = z.object({ results: z.array(triageCardSchema).min(1).max(10) }).strict();
export type TriageCard = z.infer<typeof triageCardSchema>;

export function splitEmails(text: string) {
  const emails = text.replace(/\r\n?/g, '\n').split(/^[\t ]*---[\t ]*$/m).map(mail => mail.trim()).filter(Boolean);
  if (!emails.length) throw new Error('Wklej co najmniej jeden mail.');
  if (emails.length > 10) throw new Error('Możesz posortować najwyżej 10 maili naraz. Podziel je na mniejsze partie.');
  if (emails.some(mail => mail.length > 16000)) throw new Error('Jeden mail może mieć najwyżej 16 000 znaków. Skróć jego treść.');
  return emails;
}
export function emailHeading(email: string) {
  const header = (label: string, fallback: string) => email.match(new RegExp(`^${label}:[\\t ]*(.+)$`, 'im'))?.[1].trim().slice(0, 500) || fallback;
  return { nadawca: header('(?:Od|From)', 'Nie podano nadawcy'), temat: header('(?:Temat|Subject)', 'Nie podano tematu') };
}
function sentences(text: string) {
  return Array.from(new Intl.Segmenter('pl', { granularity: 'sentence' }).segment(text)).filter(s => /\p{L}/u.test(s.segment)).length;
}
export function validateTriageOutput(value: unknown, heading: ReturnType<typeof emailHeading>, trustedQuotes: string[] = []) {
  const parsed = triageOutputSchema.safeParse(value);
  if (!parsed.success) throw new TriageValidationError('Model zwrócił niepoprawne pola wyniku. Spróbuj ponownie.');
  const result = { ...parsed.data, ...heading };
  const body = result.szkic.replace(/\n\s*Zespół obsługi\s*$/u, '').trim();
  const checkedBody = trustedQuotes.reduce((text, quote) => text.split(quote).join('Informacja ze źródła' + (/[.!?]$/.test(quote.trim()) ? '.' : '')), body);
  if (!/\n\s*Zespół obsługi\s*$/u.test(result.szkic) || sentences(checkedBody) < 3 || sentences(checkedBody) > 5 || sentences(result.uzasadnienie) !== 1) {
    throw new TriageValidationError('Szkic nie spełnił wymagań długości lub podpisu. Spróbuj ponownie.');
  }
  const normalized = checkedBody.normalize('NFKD').replace(/\p{M}/gu, '').replace(/ł/gi, 'l').toLowerCase();
  // Outside exact, verified source quotes, reject unsupported numbers and claims.
  const unsafe = /\d|\b(?:potwierdzam\w*|gwarant\w*|zwrocimy|zwroce|wymienimy|zarezerwow\w*|otrzymalismy|zaksiegow\w*|kosztuje|wynosi|cena to|termin to|na pewno|przysluguje|wystawimy|wystawiamy)\b|\b(?:platnosc|przelew|wplata|zwrot)\b[^.!?\n]{0,40}\b(?:dotarl\w*|otrzyman\w*|wykonan\w*|zrealizowan\w*)\b/u;
  const assertions = normalized
    // A verification question is not a confirmation: "sprawdzimy, czy przelew dotarł".
    .replace(/\b(?:sprawdzimy|zweryfikujemy|ustalimy)[^.!?\n]{0,90}\bczy\s+[^.!?\n]+/gu, '')
    .replace(/\bnie\s+(?:mozemy\s+)?potwierdzam\w*/gu, '');
  if (unsafe.test(assertions)) throw new TriageValidationError('Szkic zawiera niezweryfikowane potwierdzenie lub obietnicę. Nie pokazano go jako gotowej odpowiedzi. Spróbuj ponownie.');
  return result;
}

// Independent failures never stop the other emails. Slots preserve input order.
export async function processEmailBatch(emails: string[], analyze: (email: string) => Promise<unknown>, signal: AbortSignal, validate: (value: unknown, heading: ReturnType<typeof emailHeading>) => TriageOutput = validateTriageOutput) {
  const results: TriageCard[] = new Array(emails.length);
  let cursor = 0;
  await Promise.all(Array.from({ length: Math.min(3, emails.length) }, async () => {
    while (cursor < emails.length) {
      const index = cursor++;
      const email = emails[index];
      const heading = emailHeading(email);
      try {
        signal.throwIfAborted();
        const result = validate(await analyze(email), heading);
        results[index] = { status: 'ok', index, result: { ...result, sources: result.sources ?? [] } };
      } catch (error) {
        results[index] = { status: 'error', index, ...heading, error: error instanceof TriageValidationError ? error.message : 'Nie udało się przeanalizować tego maila. Spróbuj ponownie za chwilę.' };
      }
    }
  }));
  return results;
}
export class TriageValidationError extends Error {}

const priorityRank = { wysoki: 0, 'średni': 1, niski: 2 };
export function sortTriageCards(cards: TriageCard[]) {
  return [...cards].sort((a, b) => (a.status === 'ok' ? priorityRank[a.result.priorytet] : 3) - (b.status === 'ok' ? priorityRank[b.result.priorytet] : 3) || a.index - b.index);
}
export function summarizeTriage(cards: TriageCard[]) {
  const counts = { wysoki: 0, 'średni': 0, niski: 0, errors: 0 };
  for (const card of cards) { if (card.status === 'ok') counts[card.result.priorytet]++; else counts.errors++; }
  return counts;
}
