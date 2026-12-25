import { BadRequest, route } from '@/server/guard';
import { listen } from '@/server/sarvam';

const MAX_BYTES = 4_000_000;
const EXTENSION: Record<string, string> = {
  'audio/webm': 'webm', 'audio/mp4': 'm4a', 'audio/x-m4a': 'm4a', 'audio/m4a': 'm4a', 'audio/aac': 'aac',
  'audio/mpeg': 'mp3', 'audio/mp3': 'mp3', 'audio/ogg': 'ogg', 'audio/opus': 'opus', 'audio/wav': 'wav',
  'audio/x-wav': 'wav', 'audio/wave': 'wav', 'audio/flac': 'flac', 'audio/amr': 'amr', 'video/mp4': 'mp4', 'video/webm': 'webm',
};

export const POST = route(async (req) => {
  if (Number(req.headers.get('content-length') ?? 0) > MAX_BYTES + 10_000) throw new BadRequest('too_long', 413);
  const form = await req.formData().catch(() => null);
  const audio = form?.get('audio');
  if (!(audio instanceof Blob) || audio.size === 0) throw new BadRequest('no_audio');
  if (audio.size > MAX_BYTES) throw new BadRequest('too_long', 413);
  const ext = EXTENSION[audio.type.split(';')[0]!.toLowerCase()];
  if (!ext) throw new BadRequest('not_audio', 415);
  return Response.json(await listen(audio, `quote.${ext}`));
});
