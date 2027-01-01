import { DOCUMENT_TYPES, type DocumentType } from './documents/types';
import { OcrError } from './errors';
import type { AnnotateImageRequest, BatchAnnotateImagesRequest, Feature } from './types';

type JsonObject = Record<string, unknown>;

export function isObject(value: unknown): value is JsonObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function invalid(message: string): OcrError {
  return new OcrError('INVALID_ARGUMENT', message);
}

/**
 * Checks the parts of a request that TypeScript guarantees, because plain
 * JavaScript callers get no such help. The image itself is checked later.
 */
export function assertAnnotateRequest(request: unknown, path: string): void {
  if (!isObject(request)) throw invalid(`${path} must be an object.`);
  if (!isObject(request['image'])) throw invalid(`${path}.image is required.`);
  parseFeatures(request['features'], `${path}.features`);
  parseLanguageHints(request['imageContext'], `${path}.imageContext`);
  parseDocuments(request['imageContext'], `${path}.imageContext`);
}

/** Checks a list of document types, which may also come from the configuration. */
export function assertDocuments(value: unknown, path: string): readonly DocumentType[] {
  const isType = (item: unknown): item is DocumentType =>
    (DOCUMENT_TYPES as readonly unknown[]).includes(item);
  if (!Array.isArray(value) || value.length > DOCUMENT_TYPES.length || !value.every(isType)) {
    throw invalid(`${path} must be a list of these types: ${DOCUMENT_TYPES.join(', ')}.`);
  }
  return value;
}

/** The context itself was checked together with the language hints. */
function parseDocuments(context: unknown, path: string): readonly DocumentType[] | undefined {
  const documents = isObject(context) ? (context['documents'] ?? undefined) : undefined;
  return documents === undefined ? undefined : assertDocuments(documents, `${path}.documents`);
}

function parseLanguageHints(context: unknown, path: string): readonly string[] {
  if (context === undefined || context === null) return [];
  if (!isObject(context)) throw invalid(`${path} must be an object.`);
  const languageHints = context['languageHints'] ?? [];
  if (
    !Array.isArray(languageHints) ||
    languageHints.length > 10 ||
    !languageHints.every((hint): hint is string => typeof hint === 'string' && hint.length <= 40)
  ) {
    throw invalid(`${path}.languageHints must be a list of up to 10 language codes.`);
  }
  return languageHints;
}

function parseFeatures(value: unknown, path: string): Feature[] {
  if (!Array.isArray(value) || value.length === 0 || value.length > 10) {
    throw invalid(`${path} must be a list of 1 to 10 features.`);
  }
  return value.map((feature: unknown, index) => {
    if (!isObject(feature) || typeof feature['type'] !== 'string') {
      throw invalid(`${path}[${index}].type is required.`);
    }
    // The client rejects types it does not support, so the cast is safe.
    return { type: feature['type'] as Feature['type'] };
  });
}

function parseRequest(value: unknown, path: string): AnnotateImageRequest {
  if (!isObject(value)) throw invalid(`${path} must be an object.`);
  const { image, features, imageContext } = value;
  if (!isObject(image) || typeof image['content'] !== 'string') {
    throw invalid(
      `${path}.image.content must be a base64 string. Remote images (image.source) are not supported.`,
    );
  }
  const languageHints = parseLanguageHints(imageContext, `${path}.imageContext`);
  const documents = parseDocuments(imageContext, `${path}.imageContext`);
  return {
    image: { content: image['content'] },
    features: parseFeatures(features, `${path}.features`),
    imageContext: { languageHints, ...(documents && { documents }) },
  };
}

/**
 * Validates the JSON body of an `images:annotate` call. Unknown fields are
 * dropped, and remote image URLs are refused to rule out request forgery.
 */
export function parseBatchAnnotateRequest(body: unknown): BatchAnnotateImagesRequest {
  if (!isObject(body) || !Array.isArray(body['requests'])) {
    throw invalid('The body must be a JSON object with a "requests" list.');
  }
  return {
    requests: body['requests'].map((request, index) => parseRequest(request, `requests[${index}]`)),
  };
}
