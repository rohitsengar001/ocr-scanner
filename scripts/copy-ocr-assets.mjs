// Copies the engine and some language models into the docs site, so that the
// playground works without a CDN. The files are not committed.
import { cp, mkdir, readdir, rm } from 'node:fs/promises';
import { fileURLToPath, URL } from 'node:url';

const MODELS = ['ara', 'chi_sim', 'eng', 'hin', 'kor', 'tha'];

const modules = new URL('../node_modules/', import.meta.url);
const output = new URL('../docs/public/ocr/', import.meta.url);

async function copy(source, target) {
  await cp(fileURLToPath(new URL(source, modules)), fileURLToPath(new URL(target, output)));
}

await rm(output, { recursive: true, force: true });
await mkdir(new URL('core/', output), { recursive: true });

const core = await readdir(new URL('tesseract.js-core/', modules));
await Promise.all([
  copy('tesseract.js/dist/worker.min.js', 'worker.min.js'),
  copy('tesseract.js/dist/worker.min.js.LICENSE.txt', 'worker.min.js.LICENSE.txt'),
  copy('tesseract.js-core/LICENSE', 'core/LICENSE'),
  ...core
    .filter((name) => name.endsWith('lstm.wasm.js'))
    .map((name) => copy(`tesseract.js-core/${name}`, `core/${name}`)),
  ...MODELS.map((name) =>
    copy(
      `@tesseract.js-data/${name}/4.0.0_best_int/${name}.traineddata.gz`,
      `models/${name}.traineddata.gz`,
    ),
  ),
]);
console.log(`Copied the engine and ${MODELS.length} language models to docs/public/ocr`);
