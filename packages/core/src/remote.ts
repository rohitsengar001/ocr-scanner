import { OcrError, codeFromRpc, isOcrErrorCode, toOcrError } from './errors';
import { readImageBytes } from './image/source';
import type {
  AnnotateImageRequest,
  AnnotateImageResponse,
  BatchAnnotateImagesRequest,
  BatchAnnotateImagesResponse,
  CallOptions,
  DetectionOptions,
  FeatureType,
  ImageContent,
  OcrClient,
} from './types';
import { isObject } from './wire';

/** Sends a JSON body to the OCR endpoint and returns the parsed response. */
export type OcrTransport = (body: unknown, signal: AbortSignal | undefined) => Promise<unknown>;

export interface FetchTransportOptions {
  /** URL of an endpoint created with the NestJS or Next.js package. */
  endpoint: string;
  /** Extra headers, or a function for values that change, such as tokens. */
  headers?: HeadersInit | (() => HeadersInit | Promise<HeadersInit>);
  /** Cookie policy, as in `fetch`. Default: `same-origin`. */
  credentials?: RequestCredentials;
  /** Replaces the global `fetch`. */
  fetch?: typeof fetch;
}

export type RemoteOcrClientOptions = (FetchTransportOptions | { transport: OcrTransport }) & {
  /** Largest image that is sent. Default: 10 MiB. */
  maxImageBytes?: number;
};

const CHUNK = 0x8000;

function toBase64(bytes: Uint8Array): string {
  let binary = '';
  // Passing all bytes at once would exceed the argument limit of the engine.
  for (let i = 0; i < bytes.length; i += CHUNK) {
    binary += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  }
  return btoa(binary);
}

/** Rebuilds an `OcrError` from the error body of an OCR endpoint. */
export function parseErrorResponse(status: number, body: unknown): OcrError {
  const error = isObject(body) ? body['error'] : undefined;
  if (isObject(error) && isOcrErrorCode(error['status']) && typeof error['message'] === 'string') {
    return new OcrError(error['status'], error['message']);
  }
  const message = `The OCR endpoint responded with HTTP ${status}.`;
  if (status === 401) return new OcrError('UNAUTHENTICATED', message);
  if (status === 403) return new OcrError('PERMISSION_DENIED', message);
  if (status === 413) return new OcrError('INVALID_ARGUMENT', message);
  if (status === 429) return new OcrError('RESOURCE_EXHAUSTED', message);
  return new OcrError('UNAVAILABLE', message);
}

function createFetchTransport(options: FetchTransportOptions): OcrTransport {
  const { endpoint, headers, credentials = 'same-origin' } = options;
  return async (body, signal) => {
    const send = options.fetch ?? fetch;
    const allHeaders = new Headers(typeof headers === 'function' ? await headers() : headers);
    allHeaders.set('content-type', 'application/json');
    let response: Response;
    try {
      response = await send(endpoint, {
        method: 'POST',
        headers: allHeaders,
        credentials,
        body: JSON.stringify(body),
        ...(signal && { signal }),
      });
    } catch (cause) {
      throw new OcrError('UNAVAILABLE', 'The OCR endpoint could not be reached.', { cause });
    }
    const json: unknown = await response.json().catch(() => undefined);
    if (!response.ok) throw parseErrorResponse(response.status, json);
    return json;
  };
}

class RemoteOcrClient implements OcrClient {
  readonly #transport: OcrTransport;
  readonly #maxImageBytes: number;

  constructor(options: RemoteOcrClientOptions) {
    // Plain JavaScript callers may forget the options.
    const given: unknown = options;
    if (!isObject(given) || !(given['transport'] || given['endpoint'])) {
      throw new OcrError('INVALID_ARGUMENT', '`endpoint` is required.');
    }
    this.#transport = 'transport' in options ? options.transport : createFetchTransport(options);
    this.#maxImageBytes = options.maxImageBytes ?? 10 * 1024 * 1024;
  }

  textDetection(image: ImageContent, options?: DetectionOptions): Promise<AnnotateImageResponse> {
    return this.#detect('TEXT_DETECTION', image, options);
  }

  documentTextDetection(
    image: ImageContent,
    options?: DetectionOptions,
  ): Promise<AnnotateImageResponse> {
    return this.#detect('DOCUMENT_TEXT_DETECTION', image, options);
  }

  async annotateImage(
    request: AnnotateImageRequest,
    options?: CallOptions,
  ): Promise<AnnotateImageResponse> {
    const { responses } = await this.batchAnnotateImages({ requests: [request] }, options);
    const response = responses[0]!;
    if (response.error) {
      throw new OcrError(codeFromRpc(response.error.code), response.error.message);
    }
    return response;
  }

  async batchAnnotateImages(
    { requests }: BatchAnnotateImagesRequest,
    { signal }: CallOptions = {},
  ): Promise<BatchAnnotateImagesResponse> {
    try {
      const body = {
        requests: await Promise.all(
          requests.map(async ({ image, features, imageContext }) => ({
            image: { content: toBase64(await readImageBytes(image.content, this.#maxImageBytes)) },
            features,
            ...(imageContext && { imageContext }),
          })),
        ),
      };
      const result = await this.#transport(body, signal);
      if (
        !isObject(result) ||
        !Array.isArray(result['responses']) ||
        result['responses'].length !== requests.length
      ) {
        throw new OcrError('UNAVAILABLE', 'The OCR endpoint sent an unexpected response.');
      }
      return result as unknown as BatchAnnotateImagesResponse;
    } catch (error) {
      if (signal?.aborted) {
        throw new OcrError('CANCELLED', 'The request was cancelled.', { cause: error });
      }
      throw toOcrError(error);
    }
  }

  async close(): Promise<void> {
    // Nothing to release: the server owns the recognition workers.
  }

  #detect(
    type: FeatureType,
    content: ImageContent,
    options?: DetectionOptions,
  ): Promise<AnnotateImageResponse> {
    const { signal, languageHints, documents } = options ?? {};
    return this.annotateImage(
      {
        image: { content },
        features: [{ type }],
        ...((languageHints ?? documents) && {
          imageContext: {
            ...(languageHints && { languageHints }),
            ...(documents && { documents }),
          },
        }),
      },
      signal && { signal },
    );
  }
}

/**
 * Creates a client that sends images to an OCR endpoint on your server. It has
 * the same interface as the local client, so both are interchangeable.
 */
export function createRemoteOcrClient(options: RemoteOcrClientOptions): OcrClient {
  return new RemoteOcrClient(options);
}
