import type { AnnotateImageResponse, OcrClient } from '@rohitsengar001/ocr-scanner-core';

import { isHosted, type ScanSettings } from './options';

/** The first scan also downloads the engine, and phones are slow. */
const TIMEOUT_MS = 180_000;

let current: { key: string; client: OcrClient } | undefined;

/** Keeps one client, and replaces it when other languages are chosen. */
async function openClient({ languages }: ScanSettings, assets: string): Promise<OcrClient> {
  const key = String(languages);
  if (current?.key === key) return current.client;
  const previous = current?.client;
  current = undefined;
  await previous?.close();

  const { createOcrClient, TesseractEngine } = await import('@rohitsengar001/ocr-scanner-core');
  const client = createOcrClient({
    languages,
    limits: { timeoutMs: TIMEOUT_MS },
    engine: new TesseractEngine({
      workerPath: `${assets}worker.min.js`,
      corePath: `${assets}core`,
      ...(isHosted(languages) && { languageDataPath: `${assets}models` }),
    }),
  });
  current = { key, client };
  return client;
}

/** Reads an image in this browser. `assets` is the address of the engine files. */
export async function scanImage(
  image: Blob,
  settings: ScanSettings,
  assets: string,
  signal: AbortSignal,
): Promise<AnnotateImageResponse> {
  const client = await openClient(settings, assets);
  const { documents, feature } = settings;
  const options = { signal, ...(documents.length > 0 && { documents }) };
  return feature === 'TEXT_DETECTION'
    ? client.textDetection(image, options)
    : client.documentTextDetection(image, options);
}

/** Frees the memory of the engine. */
export async function closeScanner(): Promise<void> {
  const client = current?.client;
  current = undefined;
  await client?.close();
}

/** Error messages of the library are written for users. Others are not. */
export function describeError(error: unknown): string {
  return error instanceof Error && error.name === 'OcrError'
    ? error.message
    : 'The image could not be read. Reload the page and try again.';
}
