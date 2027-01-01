import type { Page, Worker } from 'tesseract.js';

import { ensureModel, openAssets } from '#platform';

import { OcrError } from '../errors';
import { raceAbort } from './abort';
import { MissingModelError } from './model';
import type { TesseractAssetOptions, WorkerAssets } from './platform';
import { ENGLISH, type ScriptGroup } from './scripts';

const LSTM_ONLY = 1;
/** Missing models are looked for again after this time. */
const RETRY_MS = 60_000;

/** Page segmentation modes of Tesseract. */
export type PageMode = 'page' | 'column' | 'block' | 'sparse';
const PAGE_MODES: Readonly<Record<PageMode, string>> = {
  page: '3',
  column: '4',
  block: '6',
  sparse: '11',
};

export interface Rectangle {
  left: number;
  top: number;
  width: number;
  height: number;
}

async function createWorker(models: string[], assets: WorkerAssets): Promise<Worker> {
  const { default: tesseract } = await import('tesseract.js');
  const worker = await new Promise<Worker>((resolve, reject) => {
    tesseract
      .createWorker(models, LSTM_ONLY, {
        ...assets,
        // Without a handler tesseract.js throws outside of any promise, and
        // `createWorker` stays pending when a language model cannot be loaded.
        errorHandler: (reason: unknown) => {
          reject(new OcrError('UNAVAILABLE', 'The OCR engine could not start.', { cause: reason }));
        },
      })
      .then(resolve, reject);
  });
  // An unhandled `error` event of a worker thread would end the process.
  const thread = (worker as { worker?: { on?: (event: string, fn: () => void) => void } }).worker;
  thread?.on?.('error', () => undefined);
  return worker;
}

/** A worker of tesseract.js that switches between language models. */
export class Reader {
  readonly #worker: Worker;
  readonly #assets: WorkerAssets;
  readonly #options: TesseractAssetOptions;
  readonly #isDetecting: boolean;
  readonly #ready: Set<string>;
  readonly #missing = new Map<string, number>();
  #current: string;

  private constructor(
    worker: Worker,
    assets: WorkerAssets,
    options: TesseractAssetOptions,
    isDetecting: boolean,
    models: readonly string[],
  ) {
    this.#worker = worker;
    this.#assets = assets;
    this.#options = options;
    this.#isDetecting = isDetecting;
    this.#ready = new Set(models);
    this.#current = models.join('+');
  }

  /**
   * Starts a worker. Models that the user has chosen must all exist. While
   * detecting the language, one is enough, and the others are loaded on demand.
   */
  static async start(
    groups: readonly ScriptGroup[],
    options: TesseractAssetOptions,
    isDetecting: boolean,
  ): Promise<Reader> {
    const assets = await openAssets(options);
    let missing: unknown;
    let first: readonly string[] | undefined;
    for (const { models } of groups) {
      try {
        await Promise.all(models.map((model) => ensureModel(model, assets, options)));
        first ??= models;
        if (isDetecting) break;
      } catch (error) {
        if (!isDetecting || !(error instanceof MissingModelError)) throw error;
        missing ??= error;
      }
    }
    if (!first) throw missing;
    const worker = await createWorker([...first], assets);
    return new Reader(worker, assets, options, isDetecting, first);
  }

  /** Loads the models of a script. Returns `false` if they are not available. */
  async use(group: ScriptGroup, signal: AbortSignal): Promise<boolean> {
    const { models } = group;
    const isOptional = this.#isDetecting || group === ENGLISH;
    for (const model of models) {
      if (!(await this.#prepare(model, isOptional, signal))) return false;
    }
    if (await this.#load(models, signal)) return true;
    if (!isOptional) {
      throw new OcrError('UNAVAILABLE', `Could not load language model "${models.join('+')}".`);
    }
    this.#ready.delete(models[0]!);
    this.#missing.set(models[0]!, performance.now());
    return false;
  }

  async recognize(
    bytes: Uint8Array,
    mode: PageMode,
    /** The tilt in radians, or 'find' to let Tesseract look for it, which takes time. */
    tilt: number | 'find',
    signal: AbortSignal,
    rectangle?: Rectangle,
  ): Promise<Page> {
    // Both environments accept a Uint8Array; the typings list only `Buffer`.
    const input = bytes as unknown as Buffer;
    const recognition = this.#worker.recognize(
      input,
      {
        ...(tilt === 'find' ? { rotateAuto: true } : { rotateRadians: tilt }),
        ...(rectangle && { rectangle }),
        // Tesseract variables may be passed along with the typed options.
        ...{
          tessedit_pageseg_mode: PAGE_MODES[mode],
          // Tesseract would print guesses about the resolution as errors.
          debug_file: '/dev/null',
        },
      },
      { text: false, blocks: true },
    );
    return (await raceAbort(recognition, signal)).data;
  }

  async terminate(): Promise<void> {
    await this.#worker.terminate();
  }

  /** Makes sure that the file of a model exists. */
  async #prepare(model: string, isOptional: boolean, signal: AbortSignal): Promise<boolean> {
    if (this.#ready.has(model)) return true;
    const missingSince = this.#missing.get(model);
    if (isOptional && missingSince !== undefined && performance.now() - missingSince < RETRY_MS) {
      return false;
    }
    try {
      await raceAbort(ensureModel(model, this.#assets, this.#options), signal);
      this.#ready.add(model);
      return true;
    } catch (error) {
      if (!isOptional || !(error instanceof MissingModelError)) throw error;
      this.#missing.set(model, performance.now());
      return false;
    }
  }

  async #load(models: readonly string[], signal: AbortSignal): Promise<boolean> {
    const key = models.join('+');
    if (this.#current === key) return true;
    this.#current = '';
    try {
      await raceAbort(this.#worker.reinitialize(key, LSTM_ONLY), signal);
    } catch (error) {
      signal.throwIfAborted();
      // Browsers notice only now that a file is missing on the server.
      if (error instanceof OcrError) throw error;
      return false;
    }
    this.#current = key;
    return true;
  }
}
