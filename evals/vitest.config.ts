import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

/** Calls the live Sarvam API and spends credits, so it is kept out of `npm test`. */
export default defineConfig({
  root: fileURLToPath(new URL('..', import.meta.url)),
  resolve: { alias: { '@': fileURLToPath(new URL('../src', import.meta.url)) } },
  test: { include: ['evals/*.eval.ts'], testTimeout: 180_000, fileParallelism: true },
});
