import { cellAfter, cellsBelow, type Cell } from './layout';
import type { Gender } from './types';

/** A value, and how sure the engine is about it. */
export interface Found<Value extends string = string> {
  value: Value;
  confidence: number;
}

/** Letters and digits that look alike. */
const TO_DIGIT: Readonly<Record<string, string>> = {
  ...{ O: '0', Q: '0', D: '0', I: '1', L: '1', '|': '1' },
  ...{ Z: '2', S: '5', G: '6', T: '7', B: '8' },
};
const TO_LETTER: Readonly<Record<string, string>> = {
  ...{ '0': 'O', '1': 'I', '2': 'Z', '5': 'S', '6': 'G', '8': 'B' },
};

/** Replaces letters that look like digits. */
export function correctDigits(text: string): string {
  return text.replace(/\D/g, (char) => TO_DIGIT[char.toUpperCase()] ?? char);
}

/**
 * Reads a code with fixed places for letters (`A`) and digits (`9`), and
 * corrects look-alikes such as O and 0. At most two places may be corrected,
 * so that ordinary words do not turn into numbers.
 */
export function readCode(text: string, pattern: string): string | undefined {
  // A J at the end of a number looks like a bracket.
  const clean = text.replace(/(?<=\d)[)\]](?!\w)/g, 'J').replace(/(?<=\w)[([](?=\w)/g, '');
  const candidates = clean.toUpperCase().split(/[^A-Z0-9|]+/);
  // The engine sometimes sees a space inside of a number.
  for (const candidate of [...candidates, candidates.join('')]) {
    if (candidate.length !== pattern.length) continue;
    let corrections = 0;
    const code = Array.from(candidate, (char, index) => {
      const isDigit = /\d/.test(char);
      if (isDigit === (pattern[index] === '9') && char !== '|') return char;
      corrections += 1;
      return (pattern[index] === '9' ? TO_DIGIT : TO_LETTER)[char] ?? '?';
    }).join('');
    if (corrections <= 2 && !code.includes('?')) return code;
  }
  return undefined;
}

export function findCode(cells: readonly Cell[], pattern: string): Found | undefined {
  for (const { text, confidence } of cells) {
    const value = readCode(text, pattern);
    if (value !== undefined) return { value, confidence };
  }
  return undefined;
}

const DATE =
  /(?<![\dA-Z])([\dOIL|]\s?[\dOIL|]?)\s?[/.-]\s?([\dOIL|]\s?[\dOIL|]?)\s?[/.-]\s?([12](?:\s?[\dOIL|]){3})(?![\dA-Z])/gi;

/** Converts a date such as 15/08/1990 to 1990-08-15. Nobody was born in the future. */
export function readDate(text: string): string | undefined {
  for (const match of text.matchAll(DATE)) {
    const [day, month, year] = match
      .slice(1)
      .map((part) => correctDigits(part.replace(/\s/g, '')).padStart(2, '0'));
    const iso = `${year!}-${month!}-${day!}`;
    const date = new Date(`${iso}T00:00:00Z`);
    // Invalid dates such as 31 February would move to the next month.
    if (!Number.isNaN(date.getTime()) && date.toISOString().startsWith(iso)) {
      if (date.getTime() <= Date.now()) return iso;
    }
  }
  return undefined;
}

export function readGender(text: string): Gender | undefined {
  if (/\bfemale\b|महिला|स्त्री/i.test(text)) return 'FEMALE';
  if (/\bmale\b|पुरुष/i.test(text)) return 'MALE';
  return /\b(?:transgender|third gender)\b/i.test(text) ? 'OTHER' : undefined;
}

/** Printed words of the cards, which are never a part of a name. */
const PRINTED =
  /\b(?:government|govt|income|tax|department|permanent|account|number|signature|election|commission|elector|identity|unique|identification|authority|aadhaar|address|birth|dob|issued?|download|gender|name|help|www|specimen)\b/i;
/** Printed words that may also be a part of a name, such as India Devi. */
const RARE_NAMES = /\b(?:of|india|card|photo|year|date|male|female|sex|age|vid|sample|to)\b/gi;
/** Labels are close to their value. This is the distance in line heights. */
const MAX_DISTANCE = 4;

/** Takes the Latin name out of a text, without marks that stains have left. */
export function readName(text: string): string | undefined {
  if (/\d{3}/.test(text)) return undefined;
  const name = text
    .replace(/[^\p{Script=Latin}.' -]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .replace(/^[.' -]+|[' -]+$/g, '')
    // Edges of the photo next to the name are read as single small letters.
    .replace(/^(?:[a-z]\s+)+(?=[A-Z])/, '')
    .trim()
    // A capital I looks like a small L: Iyer, Irfan, Ishita.
    .replace(/(?<=^|[\s.-])l(?=[b-df-hj-np-tv-z])/g, 'I');
  const letters = name.replace(/[^\p{L}]/gu, '');
  if (letters.length < 3 || name.length < text.trim().length * 0.6) return undefined;
  // The first letter was lost: "eenakshi Iyer". Particles such as "de" are short.
  if (/^[a-z]{4}/.test(name)) return undefined;
  const isPrinted = PRINTED.test(name) || !/\p{L}{2}/u.test(name.replace(RARE_NAMES, ''));
  return isPrinted ? undefined : name;
}

/** Few names have two letters, but many reading mistakes do. */
const SHORT_NAME = /^(?!of|to|no|so|in|on|by|dt)[A-Z][A-Z]$/i;
const CLEAR_NAME = 0.85;

/** Reads a name with two letters. Use it only at places where there must be a name. */
export function readShortName(text: string, confidence: number): string | undefined {
  const name = text.trim();
  const isShort = SHORT_NAME.test(name) && /^[A-Z]/.test(name);
  return isShort && confidence >= CLEAR_NAME ? name : undefined;
}

/** Reads the name behind a label. */
export function readLabelledName(text: string, confidence: number): string | undefined {
  return readName(text) ?? readShortName(text, confidence);
}

/** Takes the name of a company out of a text. It may contain digits and signs. */
export function readCompanyName(text: string): string | undefined {
  const name = text
    .replace(/[^\p{Script=Latin}\d&.,'()/ -]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .replace(/^[.,' /-]+|[,' /-]+$/g, '')
    .trim();
  const letters = name.replace(/[^\p{L}]/gu, '');
  if (letters.length < 3 || name.length < text.trim().length * 0.6) return undefined;
  return /\b(?:name|birth|incorporation|formation|signature|number)\b|[a-z]{2}/.test(name)
    ? undefined
    : name;
}

/** Postal codes of India have six digits and may contain a space. */
export function readPinCode(text: string): string | undefined {
  return [...text.matchAll(/(?<![\d/])([1-9]\d{2})\s?(\d{3})(?![\d/])/g)]
    .map((match) => match[1]! + match[2]!)
    .at(-1);
}

/**
 * Finds the value of a label: behind it, in the next cell of the line, or in
 * the cell below.
 */
export function findValue<Value extends string>(
  cells: readonly Cell[],
  label: RegExp,
  read: (text: string, confidence: number) => Value | undefined,
): Found<Value> | undefined {
  for (const cell of cells) {
    const match = label.exec(cell.text);
    if (!match) continue;
    const rest = cell.text.slice(match.index + match[0].length).replace(/^[\s:;.,|/-]+/, '');
    const [below] = cellsBelow(cells, cell);
    const isNear = below && below.top - cell.bottom < (cell.bottom - cell.top) * MAX_DISTANCE;
    const next = [cellAfter(cells, cell), isNear ? below : undefined];
    for (const { text, confidence } of [{ ...cell, text: rest }, ...next.filter((c) => !!c)]) {
      const value = read(text, confidence);
      if (value !== undefined) return { value, confidence };
    }
  }
  return undefined;
}

const MAX_ADDRESS_LINES = 8;

/** Other numbers with six digits are followed by more of the address. */
const endsWithPinCode = (text: string): boolean =>
  readPinCode(text) !== undefined && /\d{3}\D{0,12}$/.test(text);

/** Collects the lines of an English address, up to the postal code. */
export function findAddress(cells: readonly Cell[]): Found | undefined {
  const label = /\baddress\b\s*[:;.-]*\s*/i;
  const start = cells.find(({ text }) => label.test(text));
  if (!start) return undefined;
  const match = label.exec(start.text)!;
  const lines = [{ ...start, text: start.text.slice(match.index + match[0].length) }];
  let last = start;
  for (const cell of cellsBelow(cells, start)) {
    if (lines.length > MAX_ADDRESS_LINES || endsWithPinCode(lines.at(-1)!.text)) break;
    const height = start.bottom - start.top;
    const isNear = cell.top - last.bottom < height * 1.5;
    const isOther = /(?:\d{4}\s){2}\d{4}|www\.|@|\b(?:vid|date|issued)\b/i.test(cell.text);
    if (!isNear || isOther) break;
    lines.push(cell);
    last = cell;
  }
  const used = lines.filter(({ text }) => text !== '');
  const value = used
    .map(({ text }) => text.trim())
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim()
    // "S/O", the son of someone, looks like a number.
    .replace(/^[5S]\/[0O](?= \p{L})/u, 'S/O');
  if (value.length < 8) return undefined;
  const confidence = used.reduce((sum, line) => sum + line.confidence, 0) / used.length;
  return { value, confidence };
}

/** Adds the postal code, which is a part of the address. */
export function splitAddress(address: Found | undefined): {
  address: Found | undefined;
  pinCode: Found | undefined;
} {
  const pinCode = address && readPinCode(address.value);
  return {
    address,
    pinCode: address && pinCode ? { value: pinCode, confidence: address.confidence } : undefined,
  };
}
