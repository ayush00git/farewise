import type { UnderstandRequest } from '@/contract';
import { say } from '@/phrases';
import { toPatches } from '@/server/extract';
import { BadRequest, route } from '@/server/guard';
import { label } from '@/server/sarvam';

export const POST = route(async (req) => {
  const body = (await req.json().catch(() => null)) as UnderstandRequest | null;
  if (!body || typeof body.text !== 'string' || (body.quote !== 'A' && body.quote !== 'B')) throw new BadRequest('bad_request');
  const text = body.text.trim();
  if (!text) throw new BadRequest('no_text');
  if (text.length > 800) throw new BadRequest('too_long', 413);
  const terms = await label(text, body.question ? say(body.question, 'hi-IN') : null);
  return Response.json(toPatches(terms, { ...body, text }));
});
