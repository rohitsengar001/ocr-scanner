export { createOcrClient, type OcrClientOptions, type OcrLimits } from './client';
export {
  DOCUMENT_TYPES,
  type AadhaarDocument,
  type AadhaarFields,
  type DocumentAnnotation,
  type DocumentType,
  type Gender,
  type PanDocument,
  type PanFields,
  type VoterIdDocument,
  type VoterIdFields,
} from './documents/types';
export type { TesseractAssetOptions } from './engine/platform';
export { TesseractEngine, type TesseractEngineOptions } from './engine/tesseract';
export type {
  EngineBlock,
  EngineContext,
  EngineImage,
  EngineLine,
  EngineParagraph,
  EngineResult,
  EngineSymbol,
  EngineWord,
  ImagePreprocessor,
  OcrEngine,
  PreprocessedImage,
  Quad,
  ImagePreview,
  UprightImage,
} from './engine/types';
export { OcrError, isOcrError, type OcrErrorCode } from './errors';
export {
  createRemoteOcrClient,
  parseErrorResponse,
  type FetchTransportOptions,
  type OcrTransport,
  type RemoteOcrClientOptions,
} from './remote';
export type * from './types';
