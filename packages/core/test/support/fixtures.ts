import sharp, { type Sharp } from 'sharp';

import type { EngineResult, OcrEngine, Quad } from '../../src/index';

export const LINES = ['Invoice number 48213', 'Thank you for your order'];

export function drawText({ size = 40, background = '#fff', color = '#000' } = {}): Sharp {
  const text = LINES.map(
    (line, i) =>
      `<text x="${size}" y="${size * (2 + i * 2)}" font-family="sans-serif" font-size="${size}" fill="${color}">${line}</text>`,
  ).join('');
  return sharp(
    Buffer.from(
      `<svg xmlns="http://www.w3.org/2000/svg" width="${size * 20}" height="${size * 6}">` +
        `<rect width="100%" height="100%" fill="${background}"/>${text}</svg>`,
    ),
  );
}

export function blankImage(width = 100, height = 50): Sharp {
  return sharp({ create: { width, height, channels: 3, background: '#fff' } });
}

export async function bytesOf(image: Sharp): Promise<Uint8Array> {
  return new Uint8Array(await image.toBuffer());
}

export function box(left: number, top: number, right: number, bottom: number): Quad {
  return [
    { x: left, y: top },
    { x: right, y: top },
    { x: right, y: bottom },
    { x: left, y: bottom },
  ];
}

export const HELLO: EngineResult = {
  blocks: [
    {
      paragraphs: [
        {
          lines: [
            {
              words: [
                { text: 'Hello', confidence: 0.9, box: box(0, 0, 40, 10) },
                { text: 'big', confidence: 0.7, box: box(50, 0, 80, 10) },
              ],
            },
            { words: [{ text: 'world', confidence: 0.8, box: box(0, 20, 40, 30) }] },
          ],
        },
      ],
    },
  ],
};

export function fakeEngine(
  recognize: OcrEngine['recognize'] = async () => HELLO,
  concurrency = 1,
): OcrEngine & { disposed: boolean } {
  return {
    concurrency,
    disposed: false,
    recognize,
    async dispose() {
      this.disposed = true;
    },
  };
}
