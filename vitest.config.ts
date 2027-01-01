import { fileURLToPath } from 'node:url';

import { defineConfig } from 'vitest/config';

const core = (path: string): string =>
  fileURLToPath(new URL(`./packages/core/src/${path}`, import.meta.url));

// Tests of the adapters run against the source of the core package.
const alias = [
  {
    find: '@rohitsengar001/ocr-scanner-angular',
    replacement: fileURLToPath(
      new URL(
        './packages/angular/dist/fesm2022/rohitsengar001-ocr-scanner-angular.mjs',
        import.meta.url,
      ),
    ),
  },
  { find: '#platform', replacement: core('engine/platform.node.ts') },
  { find: /^@rohitsengar001\/ocr-scanner-core$/, replacement: core('index.ts') },
  { find: /^@rohitsengar001\/ocr-scanner-core\/(.+)$/, replacement: core('$1.ts') },
];

const project = (name: string, environment: 'node' | 'jsdom', setupFiles: string[] = []) => ({
  resolve: { alias },
  test: {
    name,
    environment,
    root: `packages/${name}`,
    include: ['test/**/*.test.{ts,tsx}'],
    setupFiles,
    testTimeout: 30_000,
  },
});

export default defineConfig({
  test: {
    projects: [
      project('core', 'node'),
      project('nestjs', 'node', ['reflect-metadata']),
      project('nextjs', 'jsdom'),
      // Runs against `dist`, because only ng-packagr can compile the sources.
      project('angular', 'jsdom', ['./test/setup.ts']),
      { test: { name: 'docs', root: 'docs', include: ['test/**/*.test.ts'] } },
    ],
    coverage: {
      include: ['packages/{core,nestjs,nextjs}/src/**/*.ts'],
      reporter: ['text', 'lcov'],
      thresholds: { lines: 85, functions: 85, branches: 80, statements: 85 },
    },
  },
});
