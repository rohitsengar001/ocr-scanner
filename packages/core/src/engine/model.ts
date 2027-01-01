import { OcrError } from '../errors';

/** Index of the neural network in the table of a `.traineddata` file. */
const LSTM_COMPONENT = 17;
const MAX_COMPONENTS = 64;

/**
 * Checks the structure of an unpacked `.traineddata` file: a 32-bit count,
 * then a 64-bit offset for each component, or -1 if a component is missing.
 *
 * tesseract.js ends the whole process when it is given a damaged file, so
 * files are checked before it sees them.
 */
export function isUsableModel(data: Uint8Array): boolean {
  if (data.byteLength < 4) return false;
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const count = view.getInt32(0, true);
  const tableEnd = 4 + count * 8;
  if (count <= LSTM_COMPONENT || count > MAX_COMPONENTS || tableEnd > data.byteLength) return false;

  let previous = tableEnd;
  for (let i = 0; i < count; i += 1) {
    const offset = Number(view.getBigInt64(4 + i * 8, true));
    if (offset === -1) continue;
    if (offset < previous || offset >= data.byteLength) return false;
    previous = offset;
  }
  return view.getBigInt64(4 + LSTM_COMPONENT * 8, true) !== -1n;
}

/** A model that is not there, as opposed to one that is damaged or not trusted. */
export class MissingModelError extends OcrError {
  constructor(message: string, options?: ErrorOptions) {
    super('UNAVAILABLE', message, options);
  }
}
