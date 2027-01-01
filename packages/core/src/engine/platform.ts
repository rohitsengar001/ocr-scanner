/** Where the engine finds its language models and scripts. */
export interface TesseractAssetOptions {
  /**
   * Location of the `<model>.traineddata.gz` files: a directory in Node.js, a
   * URL in browsers. By default Node.js uses installed `@tesseract.js-data/*`
   * packages and falls back to a download; browsers use the jsDelivr CDN.
   */
  languageDataPath?: string;
  /** Node.js only. Set to `false` to forbid downloading language models. */
  allowDownload?: boolean;
  /** Node.js only. Directory for language models. Must not be world-writable. */
  cachePath?: string;
  /** Node.js only. Expected SHA-256 (hex) of each model file, by model name. */
  languageDataSha256?: Readonly<Record<string, string>>;
  /** Browser only. URL of `tesseract.js/dist/worker.min.js`. */
  workerPath?: string;
  /** Browser only. URL of the directory with the `tesseract.js-core` files. */
  corePath?: string;
}

/** The subset of the tesseract.js worker options that platforms control. */
export interface WorkerAssets {
  langPath?: string;
  gzip?: boolean;
  cacheMethod?: 'none' | 'write';
  workerPath?: string;
  corePath?: string;
}
