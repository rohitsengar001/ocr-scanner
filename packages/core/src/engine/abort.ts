import { OcrError, isOcrError } from '../errors';

/** Translates an abort reason into an `OcrError`. */
export function abortError(signal: AbortSignal): OcrError {
  return isOcrError(signal.reason)
    ? signal.reason
    : new OcrError('CANCELLED', 'The request was cancelled.', { cause: signal.reason });
}

/** Settles with `promise`, or rejects as soon as `signal` is aborted. */
export function raceAbort<T>(promise: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const onAbort = (): void => reject(abortError(signal));
    if (signal.aborted) {
      onAbort();
      promise.catch(() => undefined);
      return;
    }
    signal.addEventListener('abort', onAbort, { once: true });
    promise.then(resolve, reject).finally(() => signal.removeEventListener('abort', onAbort));
  });
}
