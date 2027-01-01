import { createCanvasPreprocessor } from '../preprocess/canvas';
import type { TesseractAssetOptions, WorkerAssets } from './platform';
import type { ImagePreprocessor } from './types';

/** Image clean-up needs `OffscreenCanvas`, which very old browsers lack. */
export async function loadDefaultPreprocessor(): Promise<ImagePreprocessor | undefined> {
  return typeof OffscreenCanvas === 'undefined' ? undefined : createCanvasPreprocessor();
}

/** Browsers load assets by URL, and tesseract.js caches them in IndexedDB. */
export async function openAssets(options: TesseractAssetOptions): Promise<WorkerAssets> {
  return {
    cacheMethod: 'write',
    ...(options.languageDataPath !== undefined && { langPath: options.languageDataPath }),
    ...(options.workerPath !== undefined && { workerPath: options.workerPath }),
    ...(options.corePath !== undefined && { corePath: options.corePath }),
  };
}

/** Browsers find out while loading whether a model exists. */
export const ensureModel: (
  model: string,
  assets: WorkerAssets,
  options: TesseractAssetOptions,
) => Promise<void> = async () => undefined;
