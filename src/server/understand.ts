import type { UnderstandRequest, UnderstandResponse } from '@/contract';
import { say } from '@/phrases';
import { toPatches } from './extract';
import type { LabelledTerm } from './labels';
import { label, lookAgain } from './sarvam';
import { readVerdicts } from './second-look';

/** What one message changes. The model is asked a second time only about what our rules could not settle. */
export async function understand(
  req: UnderstandRequest,
  model: { label: typeof label; lookAgain: typeof lookAgain } = { label, lookAgain },
): Promise<UnderstandResponse & { terms: LabelledTerm[] }> {
  const question = req.question ? say(req.question, 'hi-IN') : null;
  const terms = await model.label(req.text, question);
  let result = toPatches(terms, req);
  if (result.doubts.length) {
    // Without a second answer the doubtful terms stay unknown, which only costs a question.
    const answers = await model.lookAgain(req.text, question, result.doubts).catch(() => null);
    result = toPatches(terms, req, readVerdicts(req.text, result.doubts, answers));
  }
  const { doubts: _, ...answer } = result;
  return { ...answer, terms };
}
