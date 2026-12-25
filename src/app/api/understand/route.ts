import type { UnderstandRequest } from '@/contract';
import { BadRequest, route } from '@/server/guard';
import { understand } from '@/server/understand';

export const POST = route(async (req) => {
  const body = (await req.json().catch(() => null)) as UnderstandRequest | null;
  if (!body || typeof body.text !== 'string' || (body.quote !== 'A' && body.quote !== 'B')) throw new BadRequest('bad_request');
  const text = body.text.trim();
  if (!text) throw new BadRequest('no_text');
  if (text.length > 800) throw new BadRequest('too_long', 413);
  const { patches, checks, offTopic } = await understand({ ...body, text });
  return Response.json({ patches, checks, offTopic });
});
