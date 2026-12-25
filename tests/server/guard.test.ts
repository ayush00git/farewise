import { expect, it } from 'vitest';
import { allow, sameSite } from '@/server/guard';

const T = Date.UTC(2026, 11, 25);

it('limits one client to 30 requests a minute, and lets it back in later', () => {
  const results = Array.from({ length: 31 }, (_, i) => allow('fast', T + i));
  expect(results.filter(Boolean)).toHaveLength(30);
  expect(results.at(-1)).toBe(false);
  expect(allow('someone else', T + 40)).toBe(true);
  expect(allow('fast', T + 61_000)).toBe(true);
});

it('limits one slow, patient client to 300 requests a day', () => {
  const start = T + 3_600_000;
  const ok = Array.from({ length: 320 }, (_, i) => allow('patient', start + i * 10_000)).filter(Boolean);
  expect(ok).toHaveLength(300);
  expect(allow('patient', start + 25 * 3_600_000)).toBe(true);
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
