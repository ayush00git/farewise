import { expect, it } from 'vitest';
import { refuse, sameSite } from '@/server/guard';

const T = Date.UTC(2026, 11, 25);

it('limits one client to 30 requests a minute, and says when to come back', () => {
  const results = Array.from({ length: 31 }, (_, i) => refuse('fast', T + i * 100));
  expect(results.filter((r) => r === null)).toHaveLength(30);
  expect(results.at(-1)).toEqual({ error: 'busy', wait: 57 });
  expect(refuse('someone else', T + 3000)).toBeNull();
  expect(refuse('fast', T + 3000 + 57_000)).toBeNull();
});

it('limits one slow, patient client to 300 requests a day, and says so', () => {
  const start = T + 3_600_000;
  const results = Array.from({ length: 301 }, (_, i) => refuse('patient', start + i * 10_000));
  expect(results.filter((r) => r === null)).toHaveLength(300);
  const refused = results.at(-1)!;
  expect(refused.error).toBe('daily_limit');
  expect(refuse('patient', start + 3_000_000 + refused.wait * 1000)).toBeNull();
});

it.each([
  [{ 'sec-fetch-site': 'same-origin' }, true],
  [{ 'sec-fetch-site': 'cross-site', origin: 'https://evil.example', host: 'farewise.app' }, false],
  [{ origin: 'https://farewise.app', host: 'farewise.app' }, true],
  [{ origin: 'https://evil.example', host: 'farewise.app' }, false],
  [{ origin: 'null', host: 'farewise.app' }, false],
])('%j allowed: %s', (headers, ok) => {
  expect(sameSite(new Headers(headers as Record<string, string>))).toBe(ok);
});
