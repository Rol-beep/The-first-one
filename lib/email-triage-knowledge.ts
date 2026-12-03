import { z } from 'zod';
import { triageOutputSchema, validateTriageOutput, TriageValidationError, type TriageOutput, type emailHeading } from './email-triage';
import { knowledgeSimilarityThreshold } from './knowledge-sources';

export const knowledgeTriageSchema = triageOutputSchema.extend({
  zrodla: z.array(z.object({ sourceId: z.string(), cytat: z.string().min(1).max(1200) }).strict()).max(3),
  braki: z.array(z.string().trim().min(1).max(250)).max(8),
}).strict();
export const knowledgeTriageContext = z.object({
  output: knowledgeTriageSchema,
  required: z.boolean(),
  fragments: z.array(z.object({ sourceId: z.string(), title: z.string(), content: z.string(), similarity: z.number() })),
});
// This is a conservative trigger for mandatory missing-information markers.
// Retrieval itself runs for EVERY mail, so uncommon wording is also searched.
export function needsBusinessKnowledge(email: string) {
  return /cen|koszt|ile\s+(?:to|koszt|zapłac)|termin|kiedy|dostępn|grudni|zasad|regulamin|faktur|reklamac|zwrot|wymian|rabat|warunk/iu.test(email);
}
export function groundTriage(value: unknown, heading: ReturnType<typeof emailHeading>): TriageOutput {
  const context = knowledgeTriageContext.parse(value);
  const { zrodla, braki, ...base } = context.output;
  const quotes: string[] = [];
  const sources: NonNullable<TriageOutput['sources']> = [];
  for (const citation of zrodla) {
    const fragment = context.fragments.find(item => item.sourceId === citation.sourceId && item.similarity >= knowledgeSimilarityThreshold);
    if (!fragment || !fragment.content.includes(citation.cytat) || !base.szkic.includes(citation.cytat)) {
      throw new TriageValidationError('Nie udało się potwierdzić źródła szkicu. Spróbuj ponownie.');
    }
    quotes.push(citation.cytat);
    if (!sources.some(source => source.title === fragment.title)) sources.push({ sourceId: fragment.sourceId, title: fragment.title });
  }
  const result = validateTriageOutput(base, heading, quotes);
  const missing = [...new Set(braki)];
  if (context.required && !sources.length && !missing.length) missing.push('informacje o cenie, terminie lub zasadach dotyczących tej sprawy');
  if (missing.length) {
    const markers = missing.map(item => `[DO UZUPEŁNIENIA: ${item.replace(/[\[\]\r\n]/g, ' ')}]`).join('\n');
    result.szkic = result.szkic.replace(/\n\s*Zespół obsługi\s*$/u, `\n\n${markers}\n\nZespół obsługi`);
  }
  return { ...result, sources };
}
