/**
 * Keeps a public, no-login demo from spending the whole credit balance.
 * Counts live in memory, so on a serverless host each instance keeps its own.
 */
const WINDOW_MS = 60_000;
const PER_CLIENT = 30;
const PER_INSTANCE = 240;

const hits = new Map<string, number[]>();

function count(key: string, limit: number, now: number): boolean {
  const recent = (hits.get(key) ?? []).filter((t) => now - t < WINDOW_MS);
  const ok = recent.length < limit;
  if (ok) recent.push(now);
  hits.set(key, recent);
  return ok;
}

export function allow(client: string, now = Date.now()): boolean {
  if (hits.size > 5000) for (const [k, v] of hits) if (now - (v.at(-1) ?? 0) > WINDOW_MS) hits.delete(k);
  return count(`c:${client}`, PER_CLIENT, now) && count('all', PER_INSTANCE, now);
}

export class BadRequest extends Error {
  constructor(message: string, readonly status = 400) {
    super(message);
  }
}

/** Wraps a route: applies the limit, and never leaks provider errors to the browser. */
export function route(handler: (req: Request) => Promise<Response>) {
  return async (req: Request): Promise<Response> => {
    const client = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'local';
    if (!allow(client)) return Response.json({ error: 'busy' }, { status: 429, headers: { 'Retry-After': '30' } });
    try {
      return await handler(req);
    } catch (err) {
      if (err instanceof BadRequest) return Response.json({ error: err.message }, { status: err.status });
      const status = (err as { statusCode?: number }).statusCode;
      console.error('Sarvam request failed', status ?? '', err instanceof Error ? err.message.slice(0, 300) : '');
      return Response.json({ error: status === 402 ? 'out_of_credits' : 'unavailable' }, { status: 502 });
    }
  };
}
