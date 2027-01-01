import { existsSync, readdirSync, realpathSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';

import type { NextConfig } from 'next';

// These packages start worker threads from files on disk, which stops working
// once a bundler has merged them into a single file.
const EXTERNAL_PACKAGES = ['@rohitsengar001/ocr-scanner-core', 'tesseract.js'];

// One of these is chosen at run time, depending on the processor.
const ENGINE_FILES = ['', '-simd', '-relaxedsimd'].flatMap((variant) => [
  `tesseract-core${variant}.{js,wasm}`,
  `tesseract-core${variant}-lstm.{js,wasm}`,
]);

const ENGINE_DEPENDENCIES = [
  'bmp-js',
  'is-url',
  'node-fetch',
  'regenerator-runtime',
  'wasm-feature-detect',
  'zlibjs',
];

/** Finds a package like Node.js does: in the nearest `node_modules` upwards. */
function findPackage(name: string, from: string | undefined): string | undefined {
  for (let folder = from; folder; folder = dirname(folder)) {
    const candidate = join(folder, 'node_modules', name);
    // pnpm links to the real folder, and only real files can be collected.
    if (existsSync(candidate)) return realpathSync(candidate);
    if (folder === dirname(folder)) break;
  }
  return undefined;
}

/** Finds the installed packages of a scope whose names start with a prefix. */
function findScoped(scope: string, prefix: string, from: string | undefined): string[] {
  const found = new Map<string, string>();
  for (let folder = from; folder; folder = dirname(folder)) {
    const parent = join(folder, 'node_modules', scope);
    for (const name of existsSync(parent) ? readdirSync(parent) : []) {
      if (name.startsWith(prefix) && !found.has(name)) {
        found.set(name, realpathSync(join(parent, name)));
      }
    }
    if (folder === dirname(folder)) break;
  }
  return [...found.values()];
}

/**
 * Lists files that are loaded at run time, which Next.js cannot find by
 * following imports. The packages are looked up instead of assumed to be in
 * `./node_modules`, because pnpm and monorepos keep them elsewhere.
 */
function findRuntimeFiles(project: string): string[] {
  const core = findPackage(
    '@rohitsengar001/ocr-scanner-core',
    findPackage('@rohitsengar001/ocr-scanner-nextjs', project),
  );
  const tesseract = findPackage('tesseract.js', core ?? project);
  const engine = findPackage('tesseract.js-core', tesseract);
  // `sharp` is made of one package per platform, plus one with its libraries.
  const sharp = findScoped('@img', 'sharp-', findPackage('sharp', project));
  const libraries = sharp.flatMap((folder) => findScoped('@img', 'sharp-libvips-', folder));

  const files: [folder: string | undefined, patterns: string[]][] = [
    [tesseract, ['package.json', 'src/**/*.js']],
    [engine, ['package.json', ...ENGINE_FILES]],
    ...ENGINE_DEPENDENCIES.map((name): [string | undefined, string[]] => [
      findPackage(name, tesseract),
      ['**/*'],
    ]),
    ...findScoped('@tesseract.js-data', '', project).map((folder): [string, string[]] => [
      folder,
      ['package.json', '4.0.0_best_int/*'],
    ]),
    ...[...new Set([...sharp, ...libraries])].map((folder): [string, string[]] => [
      folder,
      ['**/*'],
    ]),
  ];

  return files.flatMap(([folder, patterns]) => {
    if (folder === undefined) return [];
    const path = relative(project, folder).replaceAll('\\', '/');
    const start = path.startsWith('../') ? path : `./${path}`;
    return patterns.map((pattern) => `${start}/${pattern}`);
  });
}

/**
 * Adds the settings that OCR needs to a Next.js configuration.
 *
 * @example
 * // next.config.ts
 * export default withOcr({ reactStrictMode: true });
 */
export function withOcr(config: NextConfig = {}): NextConfig {
  return {
    ...config,
    serverExternalPackages: [
      ...new Set([...(config.serverExternalPackages ?? []), ...EXTERNAL_PACKAGES]),
    ],
    outputFileTracingIncludes: {
      ...config.outputFileTracingIncludes,
      '/**': [
        ...(config.outputFileTracingIncludes?.['/**'] ?? []),
        ...findRuntimeFiles(process.cwd()),
      ],
    },
  };
}
