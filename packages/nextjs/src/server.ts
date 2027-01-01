import {
  OcrError,
  createOcrClient,
  isOcrError,
  type OcrClient,
  type OcrClientOptions,
} from '@rohitsengar001/ocr-scanner-core';
import { parseBatchAnnotateRequest, toErrorResponse } from '@rohitsengar001/ocr-scanner-core/http';

export * from '@rohitsengar001/ocr-scanner-core';
export {
  createSharpPreprocessor,
  type SharpPreprocessorOptions,
} from '@rohitsengar001/ocr-scanner-core/preprocess/sharp';

export interface OcrHandlerOptions {
  /** The client that does the work, usually from `getOcrClient()`. */
  client: OcrClient;
  /**
   * Decides whether a request may use the endpoint. Required, because
   * recognition is costly and an open endpoint invites abuse. Return `true`
   * for every request to make it public on purpose.
   */
  authorize: (request: Request) => boolean | Promise<boolean>;
  /** Largest accepted request body. Default: 20 MiB. */
  maxBodyBytes?: number;
}

export type OcrRouteHandler = (request: Request) => Promise<Response>;

const SHARED_CLIENT = Symbol.for('@rohitsengar001/ocr-scanner-nextjs/client');

/** Mistakes made by callers are not logged, so they cannot flood the log. */
function logServerError(error: OcrError): void {
  if (error.code === 'INTERNAL' || error.code === 'UNAVAILABLE') console.error(error);
}

/**
 * Returns one client for the whole server process. Next.js loads modules once
 * per route and again after every edit in development; a plain module variable
 * would start new workers each time. Options count on the first call only.
 * Server-side failures go to the console unless you pass `onError`.
 */
export function getOcrClient(options?: OcrClientOptions): OcrClient {
  const store = globalThis as Record<symbol, OcrClient | undefined>;
  return (store[SHARED_CLIENT] ??= createOcrClient({ onError: logServerError, ...options }));
}

function respondWithError(error: unknown, statusOverride?: number): Response {
  const { status, body } = toErrorResponse(error);
  const finalStatus = statusOverride ?? status;
  body.error.code = finalStatus;
  return Response.json(body, { status: finalStatus });
}

/** Reads the body but stops as soon as it exceeds the limit. */
async function readBody(request: Request, maxBytes: number): Promise<string | undefined> {
  if (Number(request.headers.get('content-length')) > maxBytes) return undefined;
  if (!request.body) return '';
  const reader = request.body.getReader();
  const decoder = new TextDecoder();
  let text = '';
  let received = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return text + decoder.decode();
    received += value.byteLength;
    if (received > maxBytes) {
      await reader.cancel();
      return undefined;
    }
    text += decoder.decode(value, { stream: true });
  }
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch (cause) {
    throw new OcrError('INVALID_ARGUMENT', 'The body is not valid JSON.', { cause });
  }
}

/**
 * Creates a `POST` route handler that accepts the same JSON as Google Vision's
 * `images:annotate` method.
 *
 * @example
 * // app/api/ocr/route.ts
 * export const POST = createOcrHandler({
 *   client: getOcrClient({ languages: ['en'] }),
 *   authorize: async () => (await auth()) !== null,
 * });
 */
export function createOcrHandler(options: OcrHandlerOptions): OcrRouteHandler {
  const { client, authorize, maxBodyBytes = 20 * 1024 * 1024 } = options;
  return async (request) => {
    try {
      if (!(await authorize(request))) {
        throw new OcrError('PERMISSION_DENIED', 'You may not use this endpoint.');
      }
      // Browsers send JSON to other origins only after a CORS check, so this
      // also stops foreign pages from posting with the cookies of a visitor.
      const [mediaType] = (request.headers.get('content-type') ?? '').split(';');
      if (mediaType?.trim().toLowerCase() !== 'application/json') {
        return respondWithError(
          new OcrError('INVALID_ARGUMENT', 'The content type must be application/json.'),
          415,
        );
      }
      const text = await readBody(request, maxBodyBytes);
      if (text === undefined) {
        return respondWithError(
          new OcrError('INVALID_ARGUMENT', `The body exceeds ${maxBodyBytes} bytes.`),
          413,
        );
      }
      const batch = parseBatchAnnotateRequest(parseJson(text));
      return Response.json(await client.batchAnnotateImages(batch, { signal: request.signal }));
    } catch (error) {
      // Anything else comes from `authorize` or a bug, and must not vanish.
      if (!isOcrError(error)) console.error(error);
      return respondWithError(error);
    }
  };
}
