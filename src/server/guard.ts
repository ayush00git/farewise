/**
 * Keeps a public, no-login demo from spending the whole credit balance.
 * Counts live in memory, so on a serverless host each instance keeps its own.
 */
const WINDOW_MS = 60_000;
const PER_CLIENT = 30;
const PER_INSTANCE = 240;
/** About 300 full conversations. A real visitor needs 10 to 20 requests. */
const PER_INSTANCE_DAY = 4000;
const PER_CLIENT_DAY = 300;
const DAY_MS = 24 * 60 * 60_000;

const hits = new Map<string, number[]>();

/** Seconds until this key may go again, or 0 after counting the request. */
function count(key: string, limit: number, now: number): number {
  const recent = (hits.get(key) ?? []).filter((t) => now - t < WINDOW_MS);
  hits.set(key, recent);
  if (recent.length >= limit) return Math.ceil((recent[0]! + WINDOW_MS - now) / 1000);
  recent.push(now);
  return 0;
}

let day = { start: 0, total: 0, clients: new Map<string, number>() };

function countDay(client: string, now: number): boolean {
  if (now - day.start >= DAY_MS) day = { start: now, total: 0, clients: new Map() };
  const own = day.clients.get(client) ?? 0;
  if (day.total >= PER_INSTANCE_DAY || own >= PER_CLIENT_DAY) return false;
  day.total++;
  day.clients.set(client, own + 1);
  return true;
}

/** Browsers say where a request came from. Another website may not spend this one's credits. */
export function sameSite(headers: Headers): boolean {
  const site = headers.get('sec-fetch-site');
  if (site) return site === 'same-origin';
  const origin = headers.get('origin');
  return !origin || URL.parse(origin)?.host === headers.get('host');
}

export interface Refusal {
  error: 'busy' | 'daily_limit';
  /** Seconds to wait. */
  wait: number;
}

/** Counts a request, or says why it must wait. */
export function refuse(client: string, now = Date.now()): Refusal | null {
  if (hits.size > 5000) for (const [k, v] of hits) if (now - (v.at(-1) ?? 0) > WINDOW_MS) hits.delete(k);
  const wait = count(`c:${client}`, PER_CLIENT, now) || count('all', PER_INSTANCE, now);
  if (wait) return { error: 'busy', wait };
  return countDay(client, now) ? null : { error: 'daily_limit', wait: Math.ceil((day.start + DAY_MS - now) / 1000) };
}

export class BadRequest extends Error {
  constructor(message: string, readonly status = 400) {
    super(message);
  }
}

/** Wraps a route: applies the limit, and never leaks provider errors to the browser. */
export function route(handler: (req: Request) => Promise<Response>) {
  return async (req: Request): Promise<Response> => {
    if (!sameSite(req.headers)) return Response.json({ error: 'bad_request' }, { status: 403 });
    const client = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'local';
    const refusal = refuse(client);
    if (refusal) return Response.json({ error: refusal.error }, { status: 429, headers: { 'Retry-After': String(refusal.wait) } });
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
