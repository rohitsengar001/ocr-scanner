import { cellAfter, cellsAbove, type Cell } from './layout';
import type { AadhaarFields } from './types';
import {
  correctDigits,
  findAddress,
  findValue,
  readDate,
  readGender,
  readName,
  readShortName,
  splitAddress,
  type Found,
} from './values';

const MULTIPLY = [
  '0123456789',
  '1234067895',
  '2340178956',
  '3401289567',
  '4012395678',
  '5987604321',
  '6598710432',
  '7659821043',
  '8765932104',
  '9876543210',
];
const PERMUTE = [
  '0123456789',
  '1576283094',
  '5803796142',
  '8916043527',
  '9453126870',
  '4286573901',
  '2793806415',
  '7046913258',
];

/** Aadhaar numbers and virtual IDs end with a check digit (Verhoeff). */
function hasCheckDigit(number: string): boolean {
  let check = 0;
  Array.from(number)
    .reverse()
    .forEach((digit, index) => {
      check = Number(MULTIPLY[check]![Number(PERMUTE[index % 8]![Number(digit)])]);
    });
  return check === 0;
}

/** Checks the form and the check digit of an Aadhaar number. */
export function isAadhaarNumber(number: string): boolean {
  return /^[2-9]\d{11}$/.test(number) && hasCheckDigit(number);
}

const BIRTH = /\b(?:d[o0]b|date of birth|year of birth|y[o0]b)\b|जन्म/i;
const VIRTUAL_ID = /(?<!\d)(?:\d{4}\s?){3}\d{4}(?!\s?\d)/;
/** The first digits may be hidden, as in XXXX XXXX 1234. */
const NUMBER = /(?<![\dX*])(?:[\dX*]{4}[\s-]?){2}\d{4}(?![\s-]?\d)/gi;
/** The same with letters that look like digits. */
const MISREAD_NUMBER = /(?<![\dA-Z])(?:[\dOILSBZ|]{4}[\s-]?){2}[\dOILSBZ|]{4}(?![\dA-Z])/gi;
const MAX_CORRECTIONS = 3;

/** Joins groups of digits that are far apart. */
function joinGroups(cells: readonly Cell[]): Cell[] {
  return cells.map((cell) => {
    let { text, confidence } = cell;
    for (let last = cell; /^[\dX*]{4}(?: [\dX*]{4})?$/i.test(text);) {
      const next = cellAfter(cells, last);
      if (!next || !/^[\dX*]{4}(?: [\dX*]{4})*$/i.test(next.text)) break;
      text += ` ${next.text}`;
      confidence = Math.min(confidence, next.confidence);
      last = next;
    }
    return { ...cell, text, confidence };
  });
}

/** Corrects letters that look like digits, if the check digit then fits. */
function findMisreadNumber(cells: readonly Cell[]): Found | undefined {
  for (const { text, confidence } of cells) {
    for (const [match] of text.matchAll(MISREAD_NUMBER)) {
      const code = match.replace(/[\s-]/g, '');
      const value = correctDigits(code);
      const corrections = code.replace(/\d/g, '').length;
      if (corrections <= MAX_CORRECTIONS && isAadhaarNumber(value)) return { value, confidence };
    }
  }
  return undefined;
}

function findNumber(cells: readonly Cell[]): Found | undefined {
  const found = joinGroups(cells).flatMap(({ text, confidence }) =>
    [...text.replace(new RegExp(VIRTUAL_ID, 'g'), ' ').matchAll(NUMBER)].map(([match]) => ({
      value: match.replace(/[\s-]/g, '').replace(/[x*]/g, 'X'),
      confidence,
    })),
  );
  return found.find(({ value }) => isAadhaarNumber(value)) ?? findMisreadNumber(cells) ?? found[0];
}

function findVirtualId(cells: readonly Cell[]): Found | undefined {
  for (const { text, confidence } of cells) {
    const value = VIRTUAL_ID.exec(text)?.[0].replace(/\s/g, '');
    // A missing number is better than one with a reading mistake.
    if (value !== undefined && hasCheckDigit(value)) return { value, confidence };
  }
  return undefined;
}

const withoutLabel = (text: string): string => text.replace(/^[^:]*(?:name|नाम)[^:]*:\s*/i, '');

/** Letters of another script that were read as Latin ones are less certain. */
const MIN_CONFIDENCE = 0.6;

/** Other dates on the card, such as the day on which it was printed. */
const OTHER_DATE = /\b(?:issued?|download|print(?:ed)?|generat\w*|enrol\w*|valid)\b/i;

/** On the card, nothing follows the gender. Sentences may contain the same words. */
function findGenderCell(cells: readonly Cell[]): Cell | undefined {
  return cells.find(
    ({ text }) => readGender(text) && /(?:male|transgender|[^a-z])\W*$/i.test(text),
  );
}

/**
 * The label of the date of birth is small, and may be unreadable. The gender is
 * right below, which tells this date from others.
 */
function findBirthCell(cells: readonly Cell[]): Cell | undefined {
  return (
    cells.find(({ text }) => BIRTH.test(text)) ??
    cellsAbove(cells, findGenderCell(cells))
      .slice(0, 2)
      .find(({ text }) => readDate(text) && !OTHER_DATE.test(text))
  );
}

const RELATIVE = /\b(?:father|husband|[sdwc]\/o)\b|पिता|पति/i;
const LOCAL_NAME = /^[\p{L}\p{M}\s.\u200c\u200d]{2,}$/u;

/** Malayalam letters without a vowel, and the older way to write them with three characters. */
const CHILLU: Readonly<Record<string, string>> = {
  ...{ ണ: 'ൺ', ന: 'ൻ', ര: 'ർ', ല: 'ൽ', ള: 'ൾ', ക: 'ൿ' },
};

function readLocalName({ text, confidence }: Cell): Found | undefined {
  const value = withoutLabel(text)
    .replace(/([ണനരലളക])\u0d4d\u200d/g, (_, letter: string) => CHILLU[letter]!)
    .replace(/[\s\u200c]+$/, '');
  const isName = LOCAL_NAME.test(value) && !/\p{Script=Latin}|सरकार|भारत/u.test(value);
  return isName && !RELATIVE.test(text) ? { value, confidence } : undefined;
}

/** The name has no label. It is above the date of birth, first in the local script. */
function findNames(cells: readonly Cell[]): { name?: Found; nameLocal?: Found } {
  const anchor = findBirthCell(cells) ?? findGenderCell(cells);
  if (!anchor) return {};
  const above = cellsAbove(cells, anchor).filter(({ confidence }) => confidence >= MIN_CONFIDENCE);
  const readAt = (index: number): string | undefined => {
    const { text, confidence } = above[index]!;
    if (RELATIVE.test(text)) return undefined;
    const next = above[index + 1];
    const name = withoutLabel(text);
    // A short name is certain if the same name in the local script is above it.
    return readName(name) ?? (next && readLocalName(next) && readShortName(name, confidence));
  };
  const index = above.findIndex((_, position) => readAt(position) !== undefined);
  const cell = above[index];
  // Without a name in English, the closest text is the one in the local script.
  const local = cell ? above[index + 1] : above.find((item) => readLocalName(item));
  const nameLocal = local && readLocalName(local);
  return {
    ...(cell && {
      name: { value: readAt(index)!, confidence: cell.confidence },
    }),
    ...(nameLocal && { nameLocal }),
  };
}

function findBirth(cells: readonly Cell[]): { dateOfBirth?: Found; yearOfBirth?: Found } {
  const cell = findBirthCell(cells);
  if (!cell) return {};
  const { text, confidence } = cell;
  // The same line may also show the day on which the card was issued.
  const label = BIRTH.exec(text);
  const own = label ? text.slice(label.index) : text;
  const date = readDate(own);
  if (date) return { dateOfBirth: { value: date, confidence } };
  const year = /(?<!\d)(?:19|20)\d{2}(?!\d)/.exec(own)?.[0];
  if (year) return { yearOfBirth: { value: year, confidence } };
  const others = cells.filter((item) => item === cell || !OTHER_DATE.test(item.text));
  const next = findValue(others, BIRTH, readDate);
  return next ? { dateOfBirth: next } : {};
}

export function readAadhaar(
  cells: readonly Cell[],
): Partial<Record<keyof AadhaarFields, Found | undefined>> {
  const genderCell = findGenderCell(cells);
  return {
    number: findNumber(cells),
    virtualId: findVirtualId(cells),
    ...findNames(cells),
    ...findBirth(cells),
    gender: genderCell && {
      value: readGender(genderCell.text)!,
      confidence: genderCell.confidence,
    },
    ...splitAddress(findAddress(cells)),
  };
}
