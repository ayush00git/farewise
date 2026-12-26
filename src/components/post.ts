import type { ErrorCode } from './strings';

export class ApiError extends Error {
  constructor(readonly code: ErrorCode) {
    super(code);
  }
}

/** The longest a visitor waits, in ms. The server gives up sooner, unless the connection itself is lost. */
const PATIENCE = { '/api/listen': 45_000, '/api/understand': 20_000, '/api/speak': 15_000 };

export async function post(path: keyof typeof PATIENCE, body: FormData | object, patience = PATIENCE[path]): Promise<Response> {
  const signal = AbortSignal.timeout(patience);
  let res: Response;
  try {
    res = await fetch(path, body instanceof FormData ? { method: 'POST', body, signal } : {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal,
    });
  } catch {
    throw new ApiError('unavailable');
  }
  if (res.ok) return res;
  const { error } = (await res.json().catch(() => ({}))) as { error?: string };
  const known: ErrorCode[] = ['too_long', 'not_audio', 'busy', 'daily_limit', 'out_of_credits'];
  throw new ApiError(known.find((k) => k === error) ?? 'unavailable');
}
