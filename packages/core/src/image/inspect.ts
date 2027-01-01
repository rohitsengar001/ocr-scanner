import { OcrError } from '../errors';

export type ImageFormat = 'png' | 'jpeg' | 'webp';

/** Facts read from the image header without decoding any pixels. */
export interface ImageInfo {
  format: ImageFormat;
  /** Width of the upright image, after applying the EXIF orientation. */
  width: number;
  /** Height of the upright image, after applying the EXIF orientation. */
  height: number;
  /** EXIF orientation from 1 to 8. */
  orientation: number;
}

interface Size {
  width: number;
  height: number;
}

/** Size of the stored pixels, before applying the orientation. */
interface StoredSize extends Size {
  orientation: number;
}

function ascii(view: DataView, offset: number, length: number): string {
  let text = '';
  for (let i = 0; i < length; i += 1) text += String.fromCharCode(view.getUint8(offset + i));
  return text;
}

/** Finds the "eXIf" chunk of a PNG image, which comes before the pixels. */
export function findPngExif(view: DataView): { start: number; end: number } | undefined {
  let offset = 8;
  while (offset + 12 <= view.byteLength) {
    const type = ascii(view, offset + 4, 4);
    const end = offset + 12 + view.getUint32(offset);
    if (type === 'IDAT' || end > view.byteLength) return undefined;
    if (type === 'eXIf') return { start: offset, end };
    offset = end;
  }
  return undefined;
}

function readPng(view: DataView): StoredSize {
  const exif = findPngExif(view);
  return {
    width: view.getUint32(16),
    height: view.getUint32(20),
    orientation: (exif && findOrientation(view, exif.start + 8, exif.end - 4)?.value) ?? 1,
  };
}

/** The "EXIF" chunk of a WebP image usually comes after the pixels. */
function findWebpOrientation(view: DataView): OrientationTag | undefined {
  let offset = 12;
  while (offset + 8 <= view.byteLength) {
    const length = view.getUint32(offset + 4, true);
    const start = offset + 8;
    if (ascii(view, offset, 4) === 'EXIF') {
      return findOrientation(view, start, Math.min(start + length, view.byteLength));
    }
    // Chunks are padded to an even length.
    offset = start + length + (length % 2);
  }
  return undefined;
}

/**
 * Marks a WebP image as upright, without turning its pixels. Browsers do not
 * agree on whether they follow the orientation in this format.
 */
export function ignoreWebpOrientation(webp: Uint8Array): Uint8Array {
  const result = new Uint8Array(webp);
  const view = new DataView(result.buffer);
  const tag = findWebpOrientation(view);
  if (tag) view.setUint16(tag.offset, 1, tag.littleEndian);
  return result;
}

function readWebpSize(view: DataView): Size {
  switch (ascii(view, 12, 4)) {
    case 'VP8X':
      return {
        width: 1 + (view.getUint32(24, true) & 0xffffff),
        height: 1 + (view.getUint32(26, true) >>> 8),
      };
    case 'VP8L': {
      const bits = view.getUint32(21, true);
      return { width: 1 + (bits & 0x3fff), height: 1 + ((bits >>> 14) & 0x3fff) };
    }
    case 'VP8 ':
      return {
        width: view.getUint16(26, true) & 0x3fff,
        height: view.getUint16(28, true) & 0x3fff,
      };
    default:
      return { width: 0, height: 0 };
  }
}

interface OrientationTag {
  value: number;
  /** Position of the two bytes that hold the value. */
  offset: number;
  littleEndian: boolean;
}

/** Finds the orientation in EXIF data, with or without the "Exif" prefix. */
function findOrientation(view: DataView, start: number, end: number): OrientationTag | undefined {
  if (end - start < 14) return undefined;
  const tiff = ascii(view, start, 4) === 'Exif' ? start + 6 : start;
  if (![0x4949, 0x4d4d].includes(view.getUint16(tiff))) return undefined;
  const littleEndian = view.getUint16(tiff) === 0x4949;
  const directory = tiff + view.getUint32(tiff + 4, littleEndian);
  if (directory + 2 > end) return undefined;
  const entries = view.getUint16(directory, littleEndian);
  for (let i = 0; i < entries; i += 1) {
    const entry = directory + 2 + i * 12;
    if (entry + 12 > end) return undefined;
    if (view.getUint16(entry, littleEndian) === 0x0112) {
      const offset = entry + 8;
      const value = view.getUint16(offset, littleEndian);
      return value >= 1 && value <= 8 ? { value, offset, littleEndian } : undefined;
    }
  }
  return undefined;
}

function isStartOfFrame(marker: number): boolean {
  // 0xC4, 0xC8 and 0xCC share the range but are not frame headers.
  return marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker);
}

function readJpeg(view: DataView): StoredSize {
  let orientation = 1;
  let offset = 2;
  while (offset + 4 <= view.byteLength) {
    if (view.getUint8(offset) !== 0xff) break;
    const marker = view.getUint8(offset + 1);
    if (marker === 0xff) {
      offset += 1;
      continue;
    }
    const length = view.getUint16(offset + 2);
    if (length < 2) break;
    if (marker === 0xe1 && orientation === 1) {
      const end = Math.min(offset + 2 + length, view.byteLength);
      orientation = findOrientation(view, offset + 4, end)?.value ?? 1;
    }
    if (isStartOfFrame(marker)) {
      return {
        height: view.getUint16(offset + 5),
        width: view.getUint16(offset + 7),
        orientation,
      };
    }
    offset += 2 + length;
  }
  return { width: 0, height: 0, orientation };
}

function toImageInfo(format: ImageFormat, stored: StoredSize): ImageInfo {
  const { width, height, orientation } = stored;
  return orientation >= 5
    ? { format, width: height, height: width, orientation }
    : { format, width, height, orientation };
}

function readHeader(view: DataView): ImageInfo | undefined {
  if (view.getUint32(0) === 0x89504e47 && view.getUint32(4) === 0x0d0a1a0a) {
    return toImageInfo('png', readPng(view));
  }
  if (view.getUint16(0) === 0xffd8) {
    return toImageInfo('jpeg', readJpeg(view));
  }
  if (ascii(view, 0, 4) === 'RIFF' && ascii(view, 8, 4) === 'WEBP') {
    return toImageInfo('webp', {
      ...readWebpSize(view),
      orientation: findWebpOrientation(view)?.value ?? 1,
    });
  }
  return undefined;
}

/**
 * Tells whether a WebP image has transparent parts. Encoders set these flags
 * only if at least one pixel is not opaque.
 */
export function isTransparentWebp(bytes: Uint8Array): boolean {
  if (bytes.byteLength < 25) return false;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (ascii(view, 0, 4) !== 'RIFF' || ascii(view, 8, 4) !== 'WEBP') return false;
  const type = ascii(view, 12, 4);
  if (type === 'VP8X') return (view.getUint8(20) & 0x10) !== 0;
  return type === 'VP8L' && (view.getUint8(24) & 0x10) !== 0;
}

/**
 * Identifies the image from its content, not from a file name or MIME type,
 * and rejects images whose decoded size would be excessive.
 */
export function inspectImage(bytes: Uint8Array, maxPixels: number): ImageInfo {
  let info: ImageInfo | undefined;
  try {
    info = readHeader(new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength));
  } catch (cause) {
    // A DataView throws a RangeError when the header is cut short.
    throw new OcrError('INVALID_ARGUMENT', 'Image header is damaged.', { cause });
  }
  if (!info) {
    throw new OcrError('INVALID_ARGUMENT', 'Unsupported image. Use PNG, JPEG or WebP.');
  }
  if (info.width === 0 || info.height === 0) {
    throw new OcrError('INVALID_ARGUMENT', 'Image header is damaged.');
  }
  if (info.width * info.height > maxPixels) {
    throw new OcrError('INVALID_ARGUMENT', `Image exceeds the limit of ${maxPixels} pixels.`);
  }
  return info;
}
