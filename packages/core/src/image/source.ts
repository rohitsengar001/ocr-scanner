import { OcrError } from '../errors';
import type { ImageContent } from '../types';

const DATA_URL = /^data:image\/[a-z0-9.+-]+(?:;[a-z0-9-]+=[^;,]*)*;base64,/i;
const BASE64 = /^[A-Za-z0-9+/_-]*={0,2}$/;

function tooLarge(maxBytes: number): OcrError {
  return new OcrError('INVALID_ARGUMENT', `Image exceeds the limit of ${maxBytes} bytes.`);
}

function decodeBase64(value: string, maxBytes: number): Uint8Array {
  const prefix = DATA_URL.exec(value.slice(0, 100))?.[0] ?? '';
  const length = value.length - prefix.length;
  // Check the size before decoding so that oversized input costs nothing.
  // Tools such as `base64` add line breaks, so allow a little more.
  if ((length * 3) / 4 > maxBytes * 1.05 + 4) throw tooLarge(maxBytes);

  const base64 = value.slice(prefix.length).replace(/\s+/g, '');
  if (!BASE64.test(base64)) {
    throw new OcrError(
      'INVALID_ARGUMENT',
      'Image strings must be base64. File paths and URLs are not accepted.',
    );
  }
  let binary: string;
  try {
    binary = atob(base64.replaceAll('-', '+').replaceAll('_', '/'));
  } catch (cause) {
    throw new OcrError('INVALID_ARGUMENT', 'Image is not valid base64.', { cause });
  }
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

/** Reads any supported input into bytes, enforcing the size limit first. */
export async function readImageBytes(content: ImageContent, maxBytes: number): Promise<Uint8Array> {
  let bytes: Uint8Array;
  if (typeof content === 'string') {
    bytes = decodeBase64(content, maxBytes);
  } else if (content instanceof Blob) {
    if (content.size > maxBytes) throw tooLarge(maxBytes);
    bytes = new Uint8Array(await content.arrayBuffer());
  } else if (ArrayBuffer.isView(content)) {
    bytes = new Uint8Array(content.buffer, content.byteOffset, content.byteLength);
  } else if (Object.prototype.toString.call(content) === '[object ArrayBuffer]') {
    bytes = new Uint8Array(content);
  } else {
    throw new OcrError(
      'INVALID_ARGUMENT',
      'Image must be a Uint8Array, ArrayBuffer, Blob or base64 string.',
    );
  }
  if (bytes.byteLength === 0) throw new OcrError('INVALID_ARGUMENT', 'Image is empty.');
  if (bytes.byteLength > maxBytes) throw tooLarge(maxBytes);
  return bytes;
}
