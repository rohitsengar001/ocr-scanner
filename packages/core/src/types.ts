/**
 * Request and response types.
 *
 * Names and shapes follow the public Google Cloud Vision `v1` REST schema for
 * text detection, so code written against Vision needs few changes.
 */

import type { DocumentAnnotation, DocumentType } from './documents/types';

/** Detection features supported by this library. */
export type FeatureType = 'TEXT_DETECTION' | 'DOCUMENT_TEXT_DETECTION';

/** A requested detection feature. */
export interface Feature {
  /**
   * `TEXT_DETECTION` looks for sparse text, such as signs in a photo.
   * `DOCUMENT_TEXT_DETECTION` expects dense text, such as a scanned page.
   */
  type: FeatureType;
}

/**
 * Image data. A string is always treated as base64 (optionally as a `data:`
 * URL), never as a file path or a remote URL.
 */
export type ImageContent = Uint8Array | ArrayBuffer | Blob | string;

/** The image to process. */
export interface Image {
  content: ImageContent;
}

/** Extra context for recognition. */
export interface ImageContext {
  /**
   * BCP-47 codes such as `en` or `hi`. Each one must be enabled through the
   * client's `languages` option. Leave empty to use every enabled language.
   */
  languageHints?: readonly string[];
  /**
   * Documents that the image may show. The fields of those that fit are
   * returned as `document` and `documentAnnotations`. An addition to the
   * Vision schema.
   */
  documents?: readonly DocumentType[];
}

/** One image and the features to run on it. */
export interface AnnotateImageRequest {
  image: Image;
  features: readonly Feature[];
  imageContext?: ImageContext;
}

/** Several images processed in one call. */
export interface BatchAnnotateImagesRequest {
  requests: readonly AnnotateImageRequest[];
}

/** A point in pixels, measured from the top-left of the upright image. */
export interface Vertex {
  x: number;
  y: number;
}

/** Corners in the order top-left, top-right, bottom-right, bottom-left. */
export interface BoundingPoly {
  vertices: Vertex[];
}

/** The whole text (first item) or a single word (all following items). */
export interface EntityAnnotation {
  description: string;
  boundingPoly: BoundingPoly;
  /** Recognition confidence from 0 to 1. */
  score: number;
  /** Set on the first item when exactly one language was used. */
  locale?: string;
}

export type BreakType = 'SPACE' | 'EOL_SURE_SPACE' | 'LINE_BREAK';

export interface TextProperty {
  detectedBreak?: { type: BreakType };
}

/** A single character. */
export interface TextSymbol {
  text: string;
  confidence: number;
  boundingBox: BoundingPoly;
  property?: TextProperty;
}

export interface Word {
  symbols: TextSymbol[];
  confidence: number;
  boundingBox: BoundingPoly;
}

export interface Paragraph {
  words: Word[];
  confidence: number;
  boundingBox: BoundingPoly;
}

export interface Block {
  blockType: 'TEXT';
  paragraphs: Paragraph[];
  confidence: number;
  boundingBox: BoundingPoly;
}

export interface Page {
  width: number;
  height: number;
  confidence: number;
  blocks: Block[];
}

/** Page > block > paragraph > word > symbol hierarchy. */
export interface TextAnnotation {
  text: string;
  pages: Page[];
}

/** One line of text. An addition to the Vision schema. */
export interface LineAnnotation {
  text: string;
  confidence: number;
  boundingPoly: BoundingPoly;
}

/** Error attached to a single image of a batch (`google.rpc.Status`). */
export interface Status {
  code: number;
  message: string;
}

/** Result for one image. */
export interface AnnotateImageResponse {
  /** Whole text first, then every word. Empty when no text was found. */
  textAnnotations: EntityAnnotation[];
  /** `null` when no text was found. */
  fullTextAnnotation: TextAnnotation | null;
  /** Lines in reading order. An addition to the Vision schema. */
  lineAnnotations: LineAnnotation[];
  /**
   * Fields of the recognised document, or `null` if it is none of those that
   * were asked for. Only set if `documents` were given. An addition to the
   * Vision schema.
   */
  document?: DocumentAnnotation | null;
  /**
   * All recognised documents, if the image shows several. The clearest one
   * comes first and is the same as `document`. Set together with it.
   */
  documentAnnotations?: DocumentAnnotation[];
  /** Only set on items of a batch response. */
  error?: Status;
}

export interface BatchAnnotateImagesResponse {
  /** Same order and length as the requests. */
  responses: AnnotateImageResponse[];
}

/** Options accepted by every client method. */
export interface CallOptions {
  /** Cancels the call and frees the recognition worker. */
  signal?: AbortSignal;
}

/** Options for the single-feature shortcuts. */
export interface DetectionOptions extends CallOptions, ImageContext {}

/** Common interface of the local and the remote client. */
export interface OcrClient {
  /** Finds sparse text, such as signs or labels in a photo. */
  textDetection(image: ImageContent, options?: DetectionOptions): Promise<AnnotateImageResponse>;
  /** Reads dense text, such as a scanned page or a receipt. */
  documentTextDetection(
    image: ImageContent,
    options?: DetectionOptions,
  ): Promise<AnnotateImageResponse>;
  /** Processes one image and throws an `OcrError` on failure. */
  annotateImage(
    request: AnnotateImageRequest,
    options?: CallOptions,
  ): Promise<AnnotateImageResponse>;
  /** Processes several images and reports failures per image. */
  batchAnnotateImages(
    request: BatchAnnotateImagesRequest,
    options?: CallOptions,
  ): Promise<BatchAnnotateImagesResponse>;
  /** Releases workers. The client cannot be used afterwards. */
  close(): Promise<void>;
}
