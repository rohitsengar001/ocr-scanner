import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { withOcr } from '../src/config';

let root: string;

beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), 'ocr-scanner-next-')));
});

afterEach(() => {
  vi.restoreAllMocks();
  rmSync(root, { recursive: true, force: true });
});

function install(...folders: string[]): void {
  for (const folder of folders) mkdirSync(join(root, folder), { recursive: true });
}

function link(from: string, to: string): void {
  mkdirSync(join(root, from, '..'), { recursive: true });
  symlinkSync(join(root, to), join(root, from), 'junction');
}

function tracedFrom(project: string): string[] {
  vi.spyOn(process, 'cwd').mockReturnValue(join(root, project));
  return withOcr().outputFileTracingIncludes!['/**']!;
}

const packages = [
  '@rohitsengar001/ocr-scanner-nextjs',
  '@rohitsengar001/ocr-scanner-core',
  'tesseract.js',
  'tesseract.js-core',
  'sharp',
  '@img/sharp-linux-x64',
  '@img/sharp-libvips-linux-x64',
  '@tesseract.js-data/eng',
];

it('finds the runtime files of a normal installation', () => {
  install(...packages.map((name) => `node_modules/${name}`));
  expect(tracedFrom('.')).toEqual(
    expect.arrayContaining([
      './node_modules/tesseract.js/src/**/*.js',
      './node_modules/tesseract.js-core/tesseract-core-simd-lstm.{js,wasm}',
      './node_modules/@img/sharp-linux-x64/**/*',
      './node_modules/@img/sharp-libvips-linux-x64/**/*',
      './node_modules/@tesseract.js-data/eng/4.0.0_best_int/*',
    ]),
  );
});

it('finds packages in the root folder of a monorepo', () => {
  install('apps/web', ...packages.map((name) => `node_modules/${name}`));
  expect(tracedFrom('apps/web')).toEqual(
    expect.arrayContaining([
      '../../node_modules/tesseract.js/src/**/*.js',
      '../../node_modules/@img/sharp-linux-x64/**/*',
    ]),
  );
});

it('finds the real folders behind the links of pnpm', () => {
  const store = 'node_modules/.pnpm';
  const real = (name: string) => `${store}/${name.replace('/', '+')}@1.0.0/node_modules/${name}`;
  const dependency = (of: string, name: string) => {
    link(`${store}/${of.replace('/', '+')}@1.0.0/node_modules/${name}`, real(name));
  };
  install(...packages.map(real));
  link(
    'node_modules/@rohitsengar001/ocr-scanner-nextjs',
    real('@rohitsengar001/ocr-scanner-nextjs'),
  );
  link('node_modules/sharp', real('sharp'));
  dependency('@rohitsengar001/ocr-scanner-nextjs', '@rohitsengar001/ocr-scanner-core');
  dependency('@rohitsengar001/ocr-scanner-core', 'tesseract.js');
  dependency('tesseract.js', 'tesseract.js-core');
  dependency('sharp', '@img/sharp-linux-x64');
  dependency('@img/sharp-linux-x64', '@img/sharp-libvips-linux-x64');

  expect(tracedFrom('.')).toEqual(
    expect.arrayContaining([
      `./${real('tesseract.js')}/src/**/*.js`,
      `./${real('tesseract.js-core')}/package.json`,
      `./${real('@img/sharp-linux-x64')}/**/*`,
      `./${real('@img/sharp-libvips-linux-x64')}/**/*`,
    ]),
  );
});

it('works when nothing is installed', () => {
  expect(tracedFrom('.')).toBeInstanceOf(Array);
});
