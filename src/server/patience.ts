import { SarvamAITimeoutError } from 'sarvamai';

export interface Limits {
  timeoutInSeconds: number;
  maxRetries: number;
  abortSignal: AbortSignal;
}

/**
 * Sarvam's library repeats a failed request but not a hung one, and when told to slow down it can
 * wait a minute before the repeat. Here a hung request gets one more go, and `seconds` covers it all.
 */
export async function within<T>(seconds: number, call: (limits: Limits) => Promise<T>): Promise<T> {
  const limits: Limits = { timeoutInSeconds: seconds / 2, maxRetries: 1, abortSignal: AbortSignal.timeout(seconds * 1000) };
  try {
    return await call(limits);
  } catch (err) {
    if (!(err instanceof SarvamAITimeoutError) || limits.abortSignal.aborted) throw err;
    return call(limits);
  }
}
