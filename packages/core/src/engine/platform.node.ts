import { createHash, randomUUID } from 'node:crypto';
import { access, mkdir, mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { homedir, tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { promisify } from 'node:util';
import { gunzip } from 'node:zlib';

import { OcrError } from '../errors';
import { createSharpPreprocessor } from '../preprocess/sharp';
import { isUsableModel, MissingModelError } from './model';
import type { TesseractAssetOptions, WorkerAssets } from './platform';
import type { ImagePreprocessor } from './types';

const DATA_VERSION = '1.0.0';
const DATA_VARIANT = '4.0.0_best_int';
const DOWNLOAD_TIMEOUT_MS = 60_000;
/** Unpacked models are smaller than this. Guards against archive bombs. */
const MAX_MODEL_BYTES = 256 * 1024 * 1024;

const unpack = promisify(gunzip);

/**
 * The same file that tesseract.js would choose. Naming it here lets tools that
 * collect the files of a deployment, such as Next.js, find the engine.
 */
function workerPath(): string {
  const require = createRequire(import.meta.url);
  return require.resolve('tesseract.js/src/worker-script/node/index.js');
}

/** Image clean-up is used automatically if `sharp` is installed. */
export async function loadDefaultPreprocessor(): Promise<ImagePreprocessor | undefined> {
  try {
    await import(/* webpackIgnore: true */ 'sharp');
  } catch (error) {
    // A broken installation is reported on use. Only a missing one is fine.
    if (/Cannot find (package|module) 'sharp'/.test(String(error))) return undefined;
  }
  return createSharpPreprocessor();
}

async function exists(path: string): Promise<boolean> {
  return access(path).then(
    () => true,
    () => false,
  );
}

function verify(model: string, data: Uint8Array, options: TesseractAssetOptions): void {
  const expected = options.languageDataSha256?.[model];
  if (expected === undefined) return;
  const actual = createHash('sha256').update(data).digest('hex');
  if (actual !== expected.toLowerCase()) {
    throw new OcrError('UNAVAILABLE', `Checksum mismatch for language model "${model}".`);
  }
}

/** Tells whether a file is a complete model, for example after a broken download. */
async function isIntact(data: Uint8Array): Promise<boolean> {
  const isPacked = data[0] === 0x1f && data[1] === 0x8b;
  try {
    return isUsableModel(
      isPacked ? await unpack(data, { maxOutputLength: MAX_MODEL_BYTES }) : data,
    );
  } catch {
    return false;
  }
}

async function assertIntact(model: string, data: Uint8Array): Promise<void> {
  if (await isIntact(data)) return;
  throw new OcrError(
    'UNAVAILABLE',
    `Language model "${model}" is damaged or has no LSTM data. Install or download it again.`,
  );
}

/** Finds a model in an installed `@tesseract.js-data/<model>` package. */
async function readInstalledModel(model: string): Promise<Uint8Array | undefined> {
  try {
    const require = createRequire(join(process.cwd(), 'package.json'));
    const manifest = require.resolve(`@tesseract.js-data/${model}/package.json`);
    return await readFile(join(dirname(manifest), DATA_VARIANT, `${model}.traineddata.gz`));
  } catch {
    return undefined;
  }
}

async function downloadModel(model: string): Promise<Uint8Array> {
  const url =
    `https://cdn.jsdelivr.net/npm/@tesseract.js-data/${model}@${DATA_VERSION}` +
    `/${DATA_VARIANT}/${model}.traineddata.gz`;
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS) });
    if (!response.ok) throw new Error(`HTTP ${response.status} for ${url}`);
    return new Uint8Array(await response.arrayBuffer());
  } catch (cause) {
    throw new MissingModelError(`Could not download language model "${model}".`, { cause });
  }
}

async function openCache(cachePath: string | undefined): Promise<string> {
  const directory =
    cachePath ??
    join(process.env['XDG_CACHE_HOME'] ?? join(homedir(), '.cache'), 'ocr-scanner', DATA_VERSION);
  try {
    await mkdir(directory, { recursive: true, mode: 0o700 });
    const probe = join(directory, `.${randomUUID()}`);
    await writeFile(probe, '');
    await rm(probe);
    return directory;
  } catch (cause) {
    if (cachePath !== undefined) {
      throw new OcrError('UNAVAILABLE', 'The configured cachePath is not writable.', { cause });
    }
    // Serverless platforms often allow writes to the temp directory only.
    // A fresh private directory stops other users from planting models.
    return mkdtemp(join(tmpdir(), 'ocr-scanner-'));
  }
}

async function ensureCached(
  model: string,
  directory: string,
  options: TesseractAssetOptions,
): Promise<void> {
  const target = join(directory, `${model}.traineddata`);
  const cached = await readFile(target).catch(() => undefined);
  // A damaged file is replaced below instead of failing on every start.
  if (cached && (await isIntact(cached))) {
    verify(model, cached, options);
    return;
  }
  let data = await readInstalledModel(model);
  if (!data) {
    if (options.allowDownload === false) {
      throw new MissingModelError(
        `Language model "${model}" is not installed. Run: npm install @tesseract.js-data/${model}`,
      );
    }
    data = await downloadModel(model);
  }
  verify(model, data, options);
  await assertIntact(model, data);
  // Rename is atomic, so parallel processes never see a half-written file.
  const partial = `${target}.${randomUUID()}`;
  await writeFile(partial, data, { mode: 0o600 });
  await rename(partial, target);
}

/** Finds the directory from which the worker reads its models. */
export async function openAssets(options: TesseractAssetOptions): Promise<WorkerAssets> {
  const { languageDataPath } = options;
  if (languageDataPath !== undefined) {
    return { langPath: languageDataPath, gzip: true, cacheMethod: 'none' };
  }
  const directory = await openCache(options.cachePath);
  return { langPath: directory, gzip: false, cacheMethod: 'none', workerPath: workerPath() };
}

/** Provides one model, so that problems surface before the worker needs it. */
export async function ensureModel(
  model: string,
  assets: WorkerAssets,
  options: TesseractAssetOptions,
): Promise<void> {
  const { languageDataPath } = options;
  if (languageDataPath === undefined) {
    await ensureCached(model, assets.langPath!, options);
    return;
  }
  const file = join(languageDataPath, `${model}.traineddata.gz`);
  if (!(await exists(file))) {
    throw new MissingModelError(`Language model "${model}" was not found.`);
  }
  const data = await readFile(file);
  verify(model, data, options);
  await assertIntact(model, data);
}
