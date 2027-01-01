import { toAnnotateImageResponse } from './annotate';
import { readDocuments } from './documents';
import type { DocumentType } from './documents/types';
import { loadDefaultPreprocessor } from '#platform';

import { raceAbort } from './engine/abort';
import { TesseractEngine } from './engine/tesseract';
import type {
  EngineContext,
  ImagePreprocessor,
  OcrEngine,
  PreprocessedImage,
} from './engine/types';
import { OcrError, toOcrError } from './errors';
import { inspectImage } from './image/inspect';
import { readImageBytes } from './image/source';
import { DETECTABLE_LANGUAGES, INDIAN_LANGUAGES, toModelName } from './languages';
import { Semaphore } from './semaphore';
import { assertAnnotateRequest, assertDocuments, isObject } from './wire';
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
  Vertex,
} from './types';

/** Limits that protect the host from oversized or excessive work. */
export interface OcrLimits {
  /** Largest accepted image file. Default: 10 MiB. */
  maxImageBytes?: number;
  /** Largest accepted width x height. Default: 40 million. */
  maxImagePixels?: number;
  /** Most images in one batch. Default: 16, as in Google Vision. */
  maxBatchSize?: number;
  /** Most images waiting for a free worker. Default: 32. */
  maxQueueSize?: number;
  /** Longest processing time per image, without waiting. Default: 60 000 ms. */
  timeoutMs?: number;
}

export interface OcrClientOptions {
  /**
   * Languages callers may use, as BCP-47 codes. Naming them is faster and more
   * accurate than the default `'auto'`, which finds out the script and reads
   * it with its most common language.
   */
  languages?: readonly string[] | 'auto';
  /**
   * Documents whose fields are returned with every scan, such as
   * `['aadhaar', 'pan']`. A call can name others. Default: none.
   */
  documents?: readonly DocumentType[];
  /** The recognition engine. Default: a `TesseractEngine` with one worker. */
  engine?: OcrEngine;
  /**
   * Improves images before recognition. By default, the built-in clean-up is
   * used with the built-in engine, in Node.js only if `sharp` is installed.
   * Set to `false` to turn it off.
   */
  preprocessor?: ImagePreprocessor | false;
  limits?: OcrLimits;
  /**
   * Called for every failed image, including those inside a batch. Use it for
   * logging: `error.cause` holds details that callers never get to see.
   */
  onError?: (error: OcrError) => void;
}

const DEFAULT_LIMITS: Required<OcrLimits> = {
  maxImageBytes: 10 * 1024 * 1024,
  maxImagePixels: 40_000_000,
  maxBatchSize: 16,
  maxQueueSize: 32,
  timeoutMs: 60_000,
};

const FEATURES: readonly string[] = ['TEXT_DETECTION', 'DOCUMENT_TEXT_DETECTION'];

function resolveLimits(limits: OcrLimits = {}): Required<OcrLimits> {
  const resolved = { ...DEFAULT_LIMITS };
  for (const key of Object.keys(DEFAULT_LIMITS) as (keyof OcrLimits)[]) {
    const value = limits[key];
    if (value === undefined) continue;
    if (!Number.isSafeInteger(value) || value < 1) {
      throw new OcrError('INVALID_ARGUMENT', `\`limits.${key}\` must be a positive integer.`);
    }
    resolved[key] = value;
  }
  return resolved;
}

/** Maps points on the processed image to whole pixels inside the original. */
function createPointMapper(
  original: { width: number; height: number },
  processed: PreprocessedImage,
): (point: Vertex) => Vertex {
  const scaleX = original.width / processed.width;
  const scaleY = original.height / processed.height;
  const toOriginal =
    processed.toOriginal ?? (({ x, y }: Vertex) => ({ x: x * scaleX, y: y * scaleY }));
  const clamp = (value: number, max: number): number =>
    Math.min(max, Math.max(0, Math.round(value)));
  return (point) => {
    const { x, y } = toOriginal(point);
    return { x: clamp(x, original.width), y: clamp(y, original.height) };
  };
}

function isLanguageList(value: unknown): value is readonly string[] {
  return Array.isArray(value) && value.every((item) => typeof item === 'string');
}

function selectFeature(request: AnnotateImageRequest): FeatureType {
  const types = request.features.map((feature) => feature.type);
  if (types.length === 0) {
    throw new OcrError('INVALID_ARGUMENT', 'At least one feature is required.');
  }
  if (types.some((type) => !FEATURES.includes(type))) {
    throw new OcrError(
      'UNIMPLEMENTED',
      'Only TEXT_DETECTION and DOCUMENT_TEXT_DETECTION are supported.',
    );
  }
  // As in Vision, document detection wins when both are requested.
  return types.includes('DOCUMENT_TEXT_DETECTION') ? 'DOCUMENT_TEXT_DETECTION' : 'TEXT_DETECTION';
}

class LocalOcrClient implements OcrClient {
  readonly #engine: OcrEngine;
  /** Loaded with the first image. */
  readonly #loadPreprocessor: () => Promise<ImagePreprocessor | undefined>;
  #preprocessor: Promise<ImagePreprocessor | undefined> | undefined;
  readonly #limits: Required<OcrLimits>;
  readonly #onError: ((error: OcrError) => void) | undefined;
  readonly #languages: ReadonlyMap<string, string>;
  readonly #detectLanguage: boolean;
  readonly #documents: readonly DocumentType[];
  readonly #semaphore: Semaphore;
  readonly #closing = new AbortController();

  constructor(options: OcrClientOptions) {
    this.#detectLanguage = options.languages === undefined || options.languages === 'auto';
    const languages: unknown = this.#detectLanguage ? DETECTABLE_LANGUAGES : options.languages;
    if (!isLanguageList(languages) || languages.length === 0) {
      throw new OcrError(
        'INVALID_ARGUMENT',
        "`languages` must be 'auto' or a list of language codes, such as ['en'].",
      );
    }
    this.#languages = new Map(languages.map((language) => [toModelName(language), language]));
    this.#documents = assertDocuments(options.documents ?? [], '`documents`');
    this.#limits = resolveLimits(options.limits);
    this.#engine = options.engine ?? new TesseractEngine();
    const { preprocessor } = options;
    // Other engines may prefer the original, so they have to opt in.
    this.#loadPreprocessor =
      preprocessor === undefined && this.#engine instanceof TesseractEngine
        ? loadDefaultPreprocessor
        : async () => (preprocessor === false ? undefined : preprocessor);
    this.#onError = options.onError;
    this.#semaphore = new Semaphore(this.#engine.concurrency, this.#limits.maxQueueSize);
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
    try {
      assertAnnotateRequest(request, 'request');
      const feature = selectFeature(request);
      const hints = request.imageContext?.languageHints;
      const documents = request.imageContext?.documents ?? this.#documents;
      const isDetecting = this.#detectLanguage && !hints?.length;
      // All known documents are Indian, so the other scripts would only be in the way.
      const isIndian = isDetecting && documents.length > 0;
      const languages = this.#selectLanguages(isIndian ? INDIAN_LANGUAGES : hints);
      const bytes = await readImageBytes(request.image.content, this.#limits.maxImageBytes);
      const info = inspectImage(bytes, this.#limits.maxImagePixels);
      const callerSignal = this.#withClosing(options?.signal);

      return await this.#semaphore.run(async () => {
        const timeout = new AbortController();
        const timer = setTimeout(() => {
          timeout.abort(new OcrError('DEADLINE_EXCEEDED', 'Text recognition took too long.'));
        }, this.#limits.timeoutMs);
        const deadline = performance.now() + this.#limits.timeoutMs;
        const signal = AbortSignal.any([callerSignal, timeout.signal]);
        try {
          const original = { bytes, ...info };
          const context: EngineContext = {
            feature,
            languages,
            signal,
            deadline,
            ...(isDetecting && { detectLanguage: true }),
          };
          const preprocess = await (this.#preprocessor ??= this.#loadPreprocessor());
          if (preprocess) this.#engine.prepare?.(context).catch(() => undefined);
          const processed = preprocess
            ? await raceAbort(preprocess(original, signal), signal)
            : original;
          const result = await this.#engine.recognize(
            {
              bytes: processed.bytes,
              width: processed.width,
              height: processed.height,
              orientation: preprocess ? 1 : info.orientation,
              ...('resize' in processed && { resize: processed.resize }),
              ...('preview' in processed && { preview: processed.preview }),
            },
            context,
          );
          const response = toAnnotateImageResponse(
            result,
            { width: info.width, height: info.height },
            createPointMapper(info, processed),
            result.language ?? (languages.length === 1 ? languages[0] : undefined),
          );
          if (documents.length === 0) return response;
          const documentAnnotations = readDocuments(result, documents);
          return { ...response, document: documentAnnotations[0] ?? null, documentAnnotations };
        } finally {
          clearTimeout(timer);
        }
      }, callerSignal);
    } catch (cause) {
      const error = toOcrError(cause);
      this.#onError?.(error);
      throw error;
    }
  }

  async batchAnnotateImages(
    batch: BatchAnnotateImagesRequest,
    options?: CallOptions,
  ): Promise<BatchAnnotateImagesResponse> {
    const { maxBatchSize } = this.#limits;
    const requests: unknown = isObject(batch) ? batch.requests : undefined;
    if (!Array.isArray(requests)) {
      throw new OcrError('INVALID_ARGUMENT', '`requests` must be a list.');
    }
    if (requests.length === 0 || requests.length > maxBatchSize) {
      throw new OcrError('INVALID_ARGUMENT', `A batch must contain 1 to ${maxBatchSize} images.`);
    }
    const responses = await Promise.all(
      requests.map(async (request: AnnotateImageRequest): Promise<AnnotateImageResponse> => {
        try {
          return await this.annotateImage(request, options);
        } catch (error) {
          const { code, rpcCode, message } = toOcrError(error);
          // Nobody reads a partial result after cancelling the whole call.
          if (code === 'CANCELLED') throw error;
          return {
            textAnnotations: [],
            fullTextAnnotation: null,
            lineAnnotations: [],
            error: { code: rpcCode, message },
          };
        }
      }),
    );
    return { responses };
  }

  async close(): Promise<void> {
    this.#closing.abort(new OcrError('CANCELLED', 'The OCR client is closed.'));
    await this.#engine.dispose();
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

  #withClosing(signal?: AbortSignal): AbortSignal {
    // Always a new signal: one shared by all images would collect listeners.
    return AbortSignal.any(signal ? [signal, this.#closing.signal] : [this.#closing.signal]);
  }

  #selectLanguages(hints: readonly string[] | null | undefined): string[] {
    if (!hints || hints.length === 0) return [...this.#languages.values()];
    const selected = hints.map((hint) => {
      const language = this.#languages.get(toModelName(hint));
      if (language === undefined) {
        throw new OcrError('INVALID_ARGUMENT', 'A language hint is not enabled on this client.');
      }
      return language;
    });
    return [...new Set(selected)];
  }
}

/**
 * Creates a client that recognises text on this machine. Create one per
 * application and reuse it: starting the engine takes longer than most scans.
 *
 * @example
 * const client = createOcrClient({ languages: ['en'] });
 * const { fullTextAnnotation } = await client.documentTextDetection(bytes);
 * await client.close();
 */
export function createOcrClient(options: OcrClientOptions = {}): OcrClient {
  return new LocalOcrClient(options);
}
