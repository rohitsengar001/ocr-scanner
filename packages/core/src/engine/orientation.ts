import { findPngExif, ignoreWebpOrientation } from '../image/inspect';
import type { Vertex } from '../types';

/** Clockwise quarter turns. */
export type Turns = 0 | 1 | 2 | 3;

/** The EXIF orientation that results from one more clockwise quarter turn. */
const NEXT_TURN: Readonly<Record<number, number>> = {
  1: 6,
  6: 3,
  3: 8,
  8: 1,
  2: 7,
  7: 4,
  4: 5,
  5: 2,
};

/** Adds quarter turns to an EXIF orientation. */
export function turnOrientation(orientation: number, turns: Turns): number {
  let result = orientation;
  for (let i = 0; i < turns; i += 1) result = NEXT_TURN[result] ?? 1;
  return result;
}

/** Converts a point on a turned image back to the image of the given size. */
export function undoTurns(
  { x, y }: Vertex,
  turns: Turns,
  { width, height }: { width: number; height: number },
): Vertex {
  switch (turns) {
    case 0:
      return { x, y };
    case 1:
      return { x: y, y: height - x };
    case 2:
      return { x: width - x, y: height - y };
    case 3:
      return { x: width - y, y: x };
  }
}

/** EXIF data that holds only the orientation. */
function createExif(orientation: number): number[] {
  // prettier-ignore
  return [
    0x4d, 0x4d, 0x00, 0x2a,             // Big-endian TIFF header
    0x00, 0x00, 0x00, 0x08,             // Offset of the first directory
    0x00, 0x01,                         // One entry
    0x01, 0x12, 0x00, 0x03,             // Orientation, type SHORT
    0x00, 0x00, 0x00, 0x01,             // One value
    0x00, orientation, 0x00, 0x00,
    0x00, 0x00, 0x00, 0x00,             // No further directory
  ];
}

/** The checksum that PNG requires for each chunk. */
export function crc32(bytes: Uint8Array | readonly number[]): number[] {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit += 1) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
  }
  const value = ~crc >>> 0;
  return [value >>> 24, (value >>> 16) & 0xff, (value >>> 8) & 0xff, value & 0xff];
}

function insert(bytes: Uint8Array, position: number, segment: readonly number[]): Uint8Array {
  const result = new Uint8Array(bytes.length + segment.length);
  result.set(bytes.subarray(0, position));
  result.set(segment, position);
  result.set(bytes.subarray(position), position + segment.length);
  return result;
}

function withoutRange(bytes: Uint8Array, range?: { start: number; end: number }): Uint8Array {
  if (!range) return bytes;
  const result = new Uint8Array(bytes.length - (range.end - range.start));
  result.set(bytes.subarray(0, range.start));
  result.set(bytes.subarray(range.end), range.start);
  return result;
}

/** Marks a PNG or WebP image as upright, without turning its pixels. */
export function withoutOrientation(bytes: Uint8Array): Uint8Array {
  if (bytes[0] !== 0x89) return ignoreWebpOrientation(bytes);
  return withoutRange(
    bytes,
    findPngExif(new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)),
  );
}

/**
 * Makes tesseract.js turn a JPEG or PNG image while reading it, without
 * decoding the image here. Returns `undefined` for other formats.
 *
 * tesseract.js finds the orientation with a pattern that matches big-endian
 * EXIF data in the first 500 bytes, in any format. Many cameras write
 * little-endian data, so their photos would be read sideways without this.
 */
export function withOrientation(bytes: Uint8Array, orientation: number): Uint8Array | undefined {
  const exif = createExif(orientation);
  if (bytes[0] === 0xff && bytes[1] === 0xd8) {
    // APP1 marker, its length, and "Exif" with two zero bytes.
    const header = [0xff, 0xe1, 0x00, exif.length + 8, 0x45, 0x78, 0x69, 0x66, 0x00, 0x00];
    return insert(bytes, 2, [...header, ...exif]);
  }
  if (bytes[0] === 0x89 && bytes[1] === 0x50) {
    // An "eXIf" chunk, right after the signature and the "IHDR" chunk.
    const chunk = [0x65, 0x58, 0x49, 0x66, ...exif];
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    return insert(withoutRange(bytes, findPngExif(view)), 33, [
      0x00,
      0x00,
      0x00,
      exif.length,
      ...chunk,
      ...crc32(chunk),
    ]);
  }
  return undefined;
}
