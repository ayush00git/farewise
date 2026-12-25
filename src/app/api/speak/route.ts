import type { SpeakRequest } from '@/contract';
import { say } from '@/phrases';
import { BadRequest, route } from '@/server/guard';
import { speak } from '@/server/sarvam';

export const POST = route(async (req) => {
  const body = (await req.json().catch(() => null)) as SpeakRequest | null;
  if (!body?.say || (body.lang !== 'hi-IN' && body.lang !== 'en-IN')) throw new BadRequest('bad_request');
  let line: string;
  try {
    line = say(body.say, body.lang);
  } catch {
    throw new BadRequest('bad_request');
  }
  if (!line || line.length > 600) throw new BadRequest('bad_request');
  return new Response(await speak(line, body.lang), {
    headers: { 'Content-Type': 'audio/mpeg', 'Cache-Control': 'private, max-age=3600' },
  });
});
