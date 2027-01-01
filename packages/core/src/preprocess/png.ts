import { crc32 } from '../engine/orientation';
import type { Size } from './geometry';

const SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
/** 300 dots per inch, in dots per metre. Without it, Tesseract guesses. */
const DENSITY = 11_811;

function toBytes(value: number): number[] {
  return [value >>> 24, (value >>> 16) & 0xff, (value >>> 8) & 0xff, value & 0xff];
}

function createChunk(type: string, data: Uint8Array | readonly number[]): Uint8Array<ArrayBuffer> {
  const chunk = new Uint8Array(data.length + 12);
  chunk.set(toBytes(data.length));
  chunk.set(
    Array.from(type, (char) => char.charCodeAt(0)),
    4,
  );
  chunk.set(data, 8);
  chunk.set(crc32(chunk.subarray(4, data.length + 8)), data.length + 8);
  return chunk;
}

/**
 * Writes a PNG with one byte per pixel. Browsers always write four, and
 * Tesseract then needs much longer to read the file.
 */
export async function encodeGreyPng(
  grey: Uint8Array | Uint8ClampedArray,
  { width, height }: Size,
): Promise<Uint8Array<ArrayBuffer>> {
  // Each row starts with a byte that says how it is filtered: 0 for not at all.
  const rows = new Uint8Array((width + 1) * height);
  for (let y = 0; y < height; y += 1) {
    rows.set(grey.subarray(y * width, (y + 1) * width), y * (width + 1) + 1);
  }
  const packed = new Blob([rows]).stream().pipeThrough(new CompressionStream('deflate'));
  const data = new Uint8Array(await new Response(packed).arrayBuffer());
  const parts = [
    Uint8Array.from(SIGNATURE),
    // 8 bits per pixel, grey, and the only methods that exist for the rest.
    createChunk('IHDR', [...toBytes(width), ...toBytes(height), 8, 0, 0, 0, 0]),
    createChunk('pHYs', [...toBytes(DENSITY), ...toBytes(DENSITY), 1]),
    createChunk('IDAT', data),
    createChunk('IEND', []),
  ];
  return new Uint8Array(await new Blob(parts).arrayBuffer());
}
