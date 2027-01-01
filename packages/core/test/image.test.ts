import sharp from 'sharp';
import { describe, expect, it } from 'vitest';

import { inspectImage } from '../src/image/inspect';
import { readImageBytes } from '../src/image/source';
import { turnOrientation, withOrientation, withoutOrientation } from '../src/engine/orientation';
import { blankImage, bytesOf } from './support/fixtures';

const MAX = 1_000_000;

describe('inspectImage', () => {
  it.each([
    ['png', blankImage().png()],
    ['jpeg', blankImage().jpeg()],
    ['jpeg', blankImage().jpeg({ progressive: true })],
    ['webp', blankImage().webp()],
    ['webp', blankImage().webp({ lossless: true })],
    ['webp', blankImage().withMetadata({ density: 72 }).webp()],
  ])('reads the size of a %s image', async (format, image) => {
    expect(inspectImage(await bytesOf(image), MAX)).toEqual({
      format,
      width: 100,
      height: 50,
      orientation: 1,
    });
  });

  it('reads extended WebP headers', async () => {
    const image = sharp({
      create: { width: 300, height: 700, channels: 4, background: '#0000' },
    }).webp();
    expect(inspectImage(await bytesOf(image), MAX)).toMatchObject({ width: 300, height: 700 });
  });

  it('swaps the sides of a photo that was taken sideways', async () => {
    const image = blankImage().withMetadata({ orientation: 6 }).jpeg();
    expect(inspectImage(await bytesOf(image), MAX)).toMatchObject({
      width: 50,
      height: 100,
      orientation: 6,
    });
  });

  it('rejects images with too many pixels without decoding them', async () => {
    const bytes = await bytesOf(blankImage(2000, 2000).png());
    expect(() => inspectImage(bytes, MAX)).toThrow(/limit of 1000000 pixels/);
  });

  it.each([
    ['BMP', [0x42, 0x4d, ...Array<number>(60).fill(0)]],
    ['SVG', [...Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>')]],
    ['PDF', [...Buffer.from('%PDF-1.7 and some more bytes')]],
  ])('rejects %s files', (_name, bytes) => {
    expect(() => inspectImage(Uint8Array.from(bytes), MAX)).toThrow(/Unsupported image/);
  });

  it('never fails with anything but an OcrError on damaged input', async () => {
    const samples = await Promise.all([
      bytesOf(blankImage().png()),
      bytesOf(blankImage().withMetadata({ orientation: 3 }).jpeg()),
      bytesOf(blankImage().webp()),
    ]);
    for (const sample of samples) {
      for (let length = 0; length < Math.min(sample.length, 400); length += 1) {
        try {
          inspectImage(sample.slice(0, length), MAX);
        } catch (error) {
          expect(error).toMatchObject({ name: 'OcrError', code: 'INVALID_ARGUMENT' });
        }
      }
    }
  });
});

describe('orientation', () => {
  const photo = (format: 'png' | 'jpeg' | 'webp', orientation: number) =>
    bytesOf(blankImage().withMetadata({ orientation }).toFormat(format));

  it.each(['png', 'jpeg', 'webp'] as const)('is read from %s images', async (format) => {
    for (let orientation = 1; orientation <= 8; orientation += 1) {
      const [width, height] = orientation >= 5 ? [50, 100] : [100, 50];
      const info = inspectImage(await photo(format, orientation), MAX);
      expect(info).toEqual({ format, width, height, orientation });
    }
  });

  it.each(['png', 'webp'] as const)('can be removed from %s images', async (format) => {
    const image = withoutOrientation(await photo(format, 6));
    expect(inspectImage(image, MAX).orientation).toBe(1);
    expect((await sharp(image).autoOrient().toBuffer({ resolveWithObject: true })).info.width).toBe(
      100,
    );
  });

  it.each(['png', 'jpeg'] as const)('can be replaced in %s images', async (format) => {
    const image = withOrientation(await photo(format, 3), 8)!;
    expect(inspectImage(image, MAX).orientation).toBe(8);
    expect((await sharp(image).metadata()).width).toBe(100);
  });

  it('returns to the start after four turns', () => {
    for (let orientation = 1; orientation <= 8; orientation += 1) {
      const half = turnOrientation(orientation, 2);
      expect(half).not.toBe(orientation);
      expect(turnOrientation(half, 2)).toBe(orientation);
    }
  });
});

describe('readImageBytes', () => {
  const bytes = Uint8Array.from([1, 2, 3, 250]);
  const base64 = Buffer.from(bytes).toString('base64');

  it.each([
    ['Uint8Array', bytes],
    ['Buffer', Buffer.from(bytes)],
    ['ArrayBuffer', bytes.slice().buffer],
    ['Blob', new Blob([bytes])],
    ['base64', base64],
    ['data URL', `data:image/png;base64,${base64}`],
    ['data URL with parameters', `data:image/png;charset=utf-8;base64,${base64}`],
    ['base64 with line breaks', `${base64.slice(0, 4)}\r\n${base64.slice(4)}\n`],
    ['base64url', Buffer.from(bytes).toString('base64url')],
  ])('accepts a %s', async (_name, input) => {
    expect([...(await readImageBytes(input, 10))]).toEqual([...bytes]);
  });

  it('respects the offset of a view', async () => {
    const view = new Uint8Array(Uint8Array.from([9, 9, 1, 2]).buffer, 2, 2);
    expect([...(await readImageBytes(view, 10))]).toEqual([1, 2]);
  });

  it.each([
    ['a URL', 'http://169.254.169.254/latest/meta-data'],
    ['a path', '..\\secrets.txt'],
    ['a file URL', 'file:///etc/passwd'],
    ['nothing', ''],
    ['an object', {} as never],
    ['null', null as never],
  ])('rejects %s', async (_name, input) => {
    await expect(readImageBytes(input, 1000)).rejects.toMatchObject({ code: 'INVALID_ARGUMENT' });
  });

  it.each([
    ['bytes', new Uint8Array(11)],
    ['blobs', new Blob([new Uint8Array(11)])],
    ['base64', Buffer.alloc(20).toString('base64')],
  ])('rejects oversized %s', async (_name, input) => {
    await expect(readImageBytes(input, 10)).rejects.toThrow(/limit of 10 bytes/);
  });
});
