import type { FeatureType, Vertex } from '../types';

/** Corners in the order top-left, top-right, bottom-right, bottom-left. */
export type Quad = readonly [Vertex, Vertex, Vertex, Vertex];

export interface EngineSymbol {
  text: string;
  /** From 0 to 1. */
  confidence: number;
  box: Quad;
}

export interface EngineWord {
  text: string;
  /** From 0 to 1. */
  confidence: number;
  box: Quad;
  /** Optional. Words without symbols are reported as one symbol. */
  symbols?: readonly EngineSymbol[];
  /**
   * Set to `false` if no space follows, as in Thai. Spaces inside Chinese and
   * Japanese text are left out automatically. Default: true.
   */
  spaceAfter?: boolean;
}

export interface EngineLine {
  words: readonly EngineWord[];
}

export interface EngineParagraph {
  lines: readonly EngineLine[];
}

export interface EngineBlock {
  paragraphs: readonly EngineParagraph[];
}

export interface EngineResult {
  blocks: readonly EngineBlock[];
  /** The language of the text, if the engine has detected it. */
  language?: string;
}

/** A small greyscale copy of an image, with one byte per pixel. */
export interface ImagePreview {
  grey: Uint8Array | Uint8ClampedArray;
  width: number;
  height: number;
}

/** An image without any metadata that needs attention. */
export interface UprightImage {
  bytes: Uint8Array;
  width: number;
  height: number;
}

/** A validated image that is ready for recognition. */
export interface EngineImage {
  bytes: Uint8Array;
  /** Size of the upright image. Boxes must use this coordinate space. */
  width: number;
  height: number;
  /** EXIF orientation (1 to 8) that is still to be applied to `bytes`. */
  orientation: number;
  /** Returns a smaller copy. Only available if a preprocessor provides it. */
  resize?: (factor: number) => Promise<UprightImage>;
  /** Dark text on white. Only available if a preprocessor provides it. */
  preview?: ImagePreview;
}

export interface EngineContext {
  feature: FeatureType;
  /** Languages exactly as configured on the client. */
  languages: readonly string[];
  /**
   * Set if nobody has chosen the languages. `languages` then lists one common
   * language per script, and the engine should find out which one is used.
   */
  detectLanguage?: boolean;
  /** Aborted on cancellation and on timeout. The engine must then stop. */
  signal: AbortSignal;
  /**
   * When the timeout will happen, on the clock of `performance.now()`. Engines
   * can use it to skip optional work.
   */
  deadline?: number;
}

/** Implement this interface to plug in another OCR engine. */
export interface OcrEngine {
  /** How many images the engine can process at the same time. */
  readonly concurrency: number;
  recognize(image: EngineImage, context: EngineContext): Promise<EngineResult>;
  /**
   * Optional. Called while the image is still being cleaned up, so that the
   * engine can start in the meantime. Errors are ignored here, because they
   * will show up again in `recognize`.
   */
  prepare?(context: EngineContext): Promise<void>;
  /** Releases all resources. */
  dispose(): Promise<void>;
}

/** An upright image produced by a preprocessor. */
export interface PreprocessedImage extends UprightImage {
  /**
   * Converts a point back to the upright original. Only needed when the image
   * was changed by more than resizing, for example by rotating it.
   */
  toOriginal?: (point: Vertex) => Vertex;
  /**
   * Returns a smaller copy. Optional: the built-in engine uses it for scripts
   * that it reads better at a certain size.
   */
  resize?: (factor: number) => Promise<UprightImage>;
  /**
   * Small copy with dark text on white. Optional: the built-in engine uses it
   * to notice lines that it has skipped.
   */
  preview?: ImagePreview;
}

/** Improves an image before recognition. */
export type ImagePreprocessor = (
  image: EngineImage,
  signal: AbortSignal,
) => Promise<PreprocessedImage>;
