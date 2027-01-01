import { defineConfig, type Options } from 'tsup';

const shared: Options = {
  format: ['esm', 'cjs'],
  target: 'es2022',
  // Shares code between the entries instead of repeating it in each of them.
  splitting: true,
  external: ['sharp', 'tesseract.js'],
};

export default defineConfig([
  {
    ...shared,
    platform: 'node',
    // Provides `import.meta.url` in the CommonJS build.
    shims: true,
    entry: {
      index: 'src/index.ts',
      local: 'src/local.ts',
      http: 'src/http.ts',
      'preprocess/sharp': 'src/preprocess/sharp.ts',
      'preprocess/canvas': 'src/preprocess/canvas.ts',
    },
    dts: true,
    esbuildOptions(options) {
      options.alias = { '#platform': './src/engine/platform.node.ts' };
    },
  },
  {
    // Same API without any Node.js import, chosen by the "browser" condition.
    ...shared,
    platform: 'browser',
    entry: { 'index.browser': 'src/index.ts', 'local.browser': 'src/local.ts' },
    esbuildOptions(options) {
      options.alias = { '#platform': './src/engine/platform.browser.ts' };
    },
  },
]);
