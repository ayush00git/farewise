import { afterEach, expect, it, vi } from 'vitest';
import { post } from '@/components/post';

afterEach(() => vi.unstubAllGlobals());

/** A server that takes the request and never answers. */
const hang = (_: string, { signal }: RequestInit) =>
  new Promise<Response>((_, reject) => signal!.addEventListener('abort', () => reject(signal!.reason)));

it('gives up on a server that never answers', async () => {
  vi.stubGlobal('fetch', vi.fn(hang));
  await expect(post('/api/understand', { text: 'x' }, 20)).rejects.toMatchObject({ code: 'unavailable' });
});

it('gives up on a recording that never finishes sending', async () => {
  vi.stubGlobal('fetch', vi.fn(hang));
  await expect(post('/api/listen', new FormData(), 20)).rejects.toMatchObject({ code: 'unavailable' });
});

it('passes on what the server says went wrong', async () => {
  vi.stubGlobal('fetch', async () => Response.json({ error: 'busy' }, { status: 429 }));
  await expect(post('/api/understand', {})).rejects.toMatchObject({ code: 'busy' });
  vi.stubGlobal('fetch', async () => new Response('<html>', { status: 504 }));
  await expect(post('/api/understand', {})).rejects.toMatchObject({ code: 'unavailable' });
});
