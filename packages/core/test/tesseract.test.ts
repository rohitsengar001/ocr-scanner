import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Worker } from 'node:worker_threads';

import sharp from 'sharp';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  createOcrClient,
  OcrError,
  TesseractEngine,
  type AnnotateImageResponse,
  type OcrClient,
} from '../src/index';
import { createSharpPreprocessor } from '../src/preprocess/sharp';
import { bytesOf, drawText, LINES } from './support/fixtures';

// These tests run the real engine. The English model comes from the installed
// `@tesseract.js-data/eng` package, so no network access is needed.
let cachePath: string;
let plain: OcrClient;
let enhanced: OcrClient;

beforeAll(async () => {
  cachePath = await mkdtemp(join(tmpdir(), 'ocr-scanner-test-'));
  const options = { allowDownload: false, cachePath };
  const languages = ['en'];
  plain = createOcrClient({ languages, engine: new TesseractEngine(options), preprocessor: false });
  enhanced = createOcrClient({
    languages,
    engine: new TesseractEngine(options),
    preprocessor: createSharpPreprocessor(),
  });
});

afterAll(async () => {
  await Promise.all([plain.close(), enhanced.close()]);
  await rm(cachePath, { recursive: true, force: true });
});

const textOf = (response: AnnotateImageResponse) => response.fullTextAnnotation?.text;
const expected = LINES.join('\n');

function centreOf(response: AnnotateImageResponse, word: string): { x: number; y: number } {
  const found = response.textAnnotations.slice(1).find((item) => item.description === word)!;
  const { vertices } = found.boundingPoly;
  return {
    x: vertices.reduce((sum, { x }) => sum + x, 0) / 4,
    y: vertices.reduce((sum, { y }) => sum + y, 0) / 4,
  };
}

describe('recognition', () => {
  it.each(['png', 'jpeg', 'webp'] as const)('reads %s images', async (format) => {
    const response = await plain.documentTextDetection(await bytesOf(drawText().toFormat(format)));
    expect(textOf(response)).toBe(expected);
    expect(response.textAnnotations[0]!.score).toBeGreaterThan(0.8);
  });

  it('finds sparse text', async () => {
    expect(textOf(await plain.textDetection(await bytesOf(drawText().png())))).toBe(expected);
  });

  it.each([90, 180, 270])('reads a page turned by %i degrees', async (degrees) => {
    const straight = await bytesOf(drawText().png());
    const turned = await bytesOf(sharp(straight).rotate(degrees).jpeg({ quality: 95 }));
    for (const client of [plain, enhanced]) {
      const before = centreOf(await client.documentTextDetection(straight), 'number');
      const response = await client.documentTextDetection(turned);
      expect(textOf(response)).toBe(expected);
      const { x, y } = centreOf(response, 'number');
      const target = {
        90: { x: 240 - before.y, y: before.x },
        180: { x: 800 - before.x, y: 240 - before.y },
        270: { x: before.y, y: 800 - before.x },
      }[degrees]!;
      expect(Math.hypot(x - target.x, y - target.y)).toBeLessThan(6);
      // The corners start at the top left of the text, so the first side points along it.
      const word = response.textAnnotations.find(({ description }) => description === 'number')!;
      const [start, end] = word.boundingPoly.vertices;
      const angle = (Math.atan2(end!.y - start!.y, end!.x - start!.x) * 180) / Math.PI;
      expect(Math.cos(((angle - degrees) * Math.PI) / 180)).toBeGreaterThan(0.99);
    }
  });

  it('reads each image once if there is no time or no wish to try other directions', async () => {
    const image = await bytesOf(drawText().rotate(180).png());
    const { width, height, orientation } = { width: 800, height: 240, orientation: 1 };
    const read = async (autoRotate: boolean, deadline: number): Promise<string> => {
      const engine = new TesseractEngine({ allowDownload: false, cachePath, autoRotate });
      const result = await engine.recognize(
        { bytes: image, width, height, orientation },
        {
          feature: 'DOCUMENT_TEXT_DETECTION',
          languages: ['en'],
          signal: new AbortController().signal,
          deadline,
        },
      );
      await engine.dispose();
      return JSON.stringify(result);
    };
    expect(await read(true, performance.now() + 60_000)).toContain('Invoice');
    expect(await read(true, performance.now() + 1)).not.toContain('Invoice');
    expect(await read(false, performance.now() + 60_000)).not.toContain('Invoice');
  });

  it('stores language models in the cache directory only', async () => {
    expect(await readdir(cachePath)).toEqual(['eng.traineddata']);
    expect(await readdir(process.cwd())).not.toContain('eng.traineddata');
  });
});

describe('image clean-up', () => {
  it('reads tiny text', async () => {
    const image = await bytesOf(drawText({ size: 10 }).png());
    expect(textOf(await enhanced.documentTextDetection(image))).toBe(expected);
  });

  it('reads a photo that is much too dark', async () => {
    const dark = await bytesOf(drawText().linear(0.3, 0).jpeg({ quality: 90 }));
    expect(textOf(await enhanced.documentTextDetection(dark))).toBe(expected);
  });

  it('reads light text on a dark background', async () => {
    const image = await bytesOf(drawText({ background: '#123', color: '#eee' }).png());
    expect(textOf(await enhanced.documentTextDetection(image))).toBe(expected);
  });
});

describe('transparent images', () => {
  it.each([
    ['white', 'png'],
    ['white', 'webp'],
    ['black', 'png'],
    ['black', 'webp'],
  ] as const)('are readable with %s letters (%s)', async (color, format) => {
    const image = await bytesOf(drawText({ background: 'none', color }).toFormat(format));
    expect(textOf(await enhanced.documentTextDetection(image))).toBe(expected);
  });

  it('are refused as WebP without clean-up instead of misread', async () => {
    const image = await bytesOf(drawText({ background: 'none' }).webp());
    await expect(plain.documentTextDetection(image)).rejects.toThrow('npm install sharp');
  });
});

it('cleans up images by default', async () => {
  const client = createOcrClient({
    engine: new TesseractEngine({ allowDownload: false, cachePath }),
  });
  const image = await bytesOf(drawText({ background: 'none', color: '#fff' }).webp());
  expect(textOf(await client.documentTextDetection(image))).toBe(expected);
  await client.close();
});

describe('coordinates', () => {
  it.each([
    ['plain', 3],
    ['enhanced', 3],
    ['enhanced', -9],
  ] as const)('point at the word in a tilted image (%s, %i degrees)', async (name, degrees) => {
    const client = name === 'plain' ? plain : enhanced;
    const straight = await bytesOf(drawText().png());
    const tilted = await drawText()
      .rotate(degrees, { background: '#fff' })
      .png()
      .toBuffer({ resolveWithObject: true });

    const before = centreOf(await client.documentTextDetection(straight), 'number');
    const after = centreOf(await client.documentTextDetection(tilted.data), 'number');

    const angle = (degrees * Math.PI) / 180;
    const x = before.x - 400;
    const y = before.y - 120;
    const target = {
      x: x * Math.cos(angle) - y * Math.sin(angle) + tilted.info.width / 2,
      y: x * Math.sin(angle) + y * Math.cos(angle) + tilted.info.height / 2,
    };
    expect(Math.hypot(after.x - target.x, after.y - target.y)).toBeLessThan(6);
  });

  it.each([3, 6, 8])('refer to the upright photo (EXIF orientation %i)', async (orientation) => {
    // Store the pixels turned the other way, as a camera held sideways does.
    const turn = { 3: 180, 6: 270, 8: 90 }[orientation]!;
    const stored = await drawText().rotate(turn).png().toBuffer();
    const photo = await sharp(stored)
      .withMetadata({ orientation })
      .jpeg({ quality: 95 })
      .toBuffer();

    for (const client of [plain, enhanced]) {
      const response = await client.documentTextDetection(photo);
      expect(textOf(response)).toBe(expected);
      expect(response.fullTextAnnotation!.pages[0]).toMatchObject({ width: 800, height: 240 });
      expect(centreOf(response, 'number').y).toBeLessThan(90);
    }
  });
});

it.each(['png', 'webp'] as const)('follows the orientation stored in %s images', async (format) => {
  const stored = await drawText().rotate(270).png().toBuffer();
  const photo = await bytesOf(sharp(stored).withMetadata({ orientation: 6 }).toFormat(format));
  const response = await enhanced.documentTextDetection(photo);
  expect(textOf(response)).toBe(expected);
  expect(response.fullTextAnnotation!.pages[0]).toMatchObject({ width: 800, height: 240 });
  if (format === 'png') {
    expect(textOf(await plain.documentTextDetection(photo))).toBe(expected);
  } else {
    await expect(plain.documentTextDetection(photo)).rejects.toThrow('npm install sharp');
  }
});

describe('failures', () => {
  it('survives a damaged image', async () => {
    const image = await bytesOf(drawText().png());
    for (const client of [plain, enhanced]) {
      await expect(client.documentTextDetection(image.slice(0, 100))).rejects.toMatchObject({
        code: 'INVALID_ARGUMENT',
        message: 'Image is damaged or incomplete.',
      });
      expect(textOf(await client.documentTextDetection(image))).toBe(expected);
    }
  });

  it('can be cancelled and used again', async () => {
    const image = await bytesOf(drawText({ size: 120 }).png());
    const controller = new AbortController();
    const running = plain.documentTextDetection(image, { signal: controller.signal });
    setTimeout(() => controller.abort(), 30);
    await expect(running).rejects.toMatchObject({ code: 'CANCELLED' });
    expect(textOf(await plain.documentTextDetection(image))).toBe(expected);
  });

  it('does not exceed the number of workers when callers leave early', async () => {
    let running = 0;
    let most = 0;
    const onWorker = (worker: Worker): void => {
      running += 1;
      most = Math.max(most, running);
      worker.once('exit', () => (running -= 1));
    };
    process.on('worker', onWorker);
    const client = createOcrClient({
      engine: new TesseractEngine({ allowDownload: false, cachePath }),
    });
    const image = await bytesOf(drawText().png());
    for (let i = 0; i < 6; i += 1) {
      const signal = AbortSignal.timeout(20);
      await expect(client.documentTextDetection(image, { signal })).rejects.toBeInstanceOf(
        OcrError,
      );
    }
    expect(textOf(await client.documentTextDetection(image))).toBe(expected);
    await client.close();
    process.off('worker', onWorker);
    expect(most).toBe(1);
  });

  it.each([
    ['cut short', (model: Buffer) => model.subarray(0, 1000)],
    ['empty', () => Buffer.alloc(0)],
    ['not a model', () => Buffer.from('<!doctype html><title>Not found</title>')],
  ])('repairs a cached model that is %s', async (_name, damage) => {
    const directory = await mkdtemp(join(tmpdir(), 'ocr-scanner-test-'));
    const file = join(directory, 'eng.traineddata');
    await writeFile(file, damage(await readFile(join(cachePath, 'eng.traineddata'))));
    const client = createOcrClient({
      engine: new TesseractEngine({ allowDownload: false, cachePath: directory }),
    });
    const image = await bytesOf(drawText().png());
    expect(textOf(await client.documentTextDetection(image))).toBe(expected);
    await client.close();
    await rm(directory, { recursive: true, force: true });
  });

  it('refuses a damaged model of your own', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'ocr-scanner-test-'));
    await writeFile(join(directory, 'eng.traineddata.gz'), 'damaged');
    const client = createOcrClient({
      engine: new TesseractEngine({ languageDataPath: directory }),
    });
    await expect(client.documentTextDetection(await bytesOf(drawText().png()))).rejects.toThrow(
      /is damaged/,
    );
    await rm(directory, { recursive: true, force: true });
  });

  it('explains how to install a missing language', async () => {
    const client = createOcrClient({
      languages: ['cy'],
      engine: new TesseractEngine({ allowDownload: false, cachePath }),
    });
    await expect(client.documentTextDetection(await bytesOf(drawText().png()))).rejects.toThrow(
      'npm install @tesseract.js-data/cym',
    );
  });

  it('refuses a language model with a wrong checksum', async () => {
    const client = createOcrClient({
      engine: new TesseractEngine({ cachePath, languageDataSha256: { eng: '00' } }),
    });
    await expect(client.documentTextDetection(await bytesOf(drawText().png()))).rejects.toThrow(
      /Checksum mismatch/,
    );
  });

  it('refuses an invalid number of workers', () => {
    expect(() => new TesseractEngine({ workers: 0 })).toThrow(OcrError);
  });
});
