import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { SarvamAIClient } from 'sarvamai';
import { afterEach, expect, it } from 'vitest';
import { within } from '@/server/patience';

let server: Server;
afterEach(() => {
  server.closeAllConnections();
  server.close();
});

const reply = { id: 'x', object: 'chat.completion', created: 0, model: 'm', choices: [{ index: 0, finish_reason: 'stop', message: { role: 'assistant', content: 'ok' } }] };

/** The real Sarvam library against a local server. Each step answers one request: 'hang', or a status and its headers. */
async function run(seconds: number, steps: ('hang' | [number, Record<string, string>?])[]) {
  let calls = 0;
  server = createServer((_, res) => {
    const step = steps[calls++] ?? [200];
    if (step === 'hang') return;
    res.writeHead(step[0], { 'Content-Type': 'application/json', ...step[1] }).end(JSON.stringify(step[0] === 200 ? reply : {}));
  });
  await new Promise<void>((ready) => server.listen(0, '127.0.0.1', ready));
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const client = new SarvamAIClient({ apiSubscriptionKey: 'test', environment: { base: url, production: url } as never });
  const started = Date.now();
  const outcome = await within(seconds, (limits) =>
    client.chat.completions({ model: 'sarvam-105b-conversations', messages: [{ role: 'user', content: 'x' }] }, limits),
  ).then((r) => r.choices[0]!.message.content, () => 'gave up');
  return { outcome, calls, took: Date.now() - started };
}

it('answers at once when Sarvam does', async () => {
  expect(await run(2, [[200]])).toMatchObject({ outcome: 'ok', calls: 1 });
});

it('asks once more after a request that hangs', async () => {
  expect(await run(0.6, ['hang', [200]])).toMatchObject({ outcome: 'ok', calls: 2 });
});

it('gives up in time when every request hangs', async () => {
  const { outcome, took } = await run(0.6, ['hang', 'hang', 'hang']);
  expect(outcome).toBe('gave up');
  expect(took).toBeLessThan(1500);
});

it('does not wait a minute because Sarvam said to', async () => {
  const { outcome, took } = await run(0.6, [[429, { 'Retry-After': '60' }], [200]]);
  expect(outcome).toBe('gave up');
  expect(took).toBeLessThan(1500);
});
