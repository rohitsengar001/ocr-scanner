import { cellsAbove, cellsBelow, type Cell } from './layout';
import type { PanFields } from './types';
import {
  findCode,
  findValue,
  readCompanyName,
  readDate,
  readLabelledName,
  readName,
  type Found,
} from './values';

const PATTERN = 'AAAAA9999A';

/** Checks the form of a PAN. The fourth letter stands for the kind of holder. */
export function isPanNumber(number: string): boolean {
  return /^[A-Z]{3}[ABCFGHJLPT][A-Z]\d{4}[A-Z]$/.test(number);
}

function findDate(cells: readonly Cell[]): Found | undefined {
  const labelled = findValue(cells, /\b(?:birth|incorporation|formation)\b/i, readDate);
  if (labelled) return labelled;
  // Older cards have no label. Newer ones also show the date of printing, as digits only.
  const cell = cells.find(({ text }) => readDate(text) && !/\p{L}{4}/u.test(text));
  return cell && { value: readDate(cell.text)!, confidence: cell.confidence };
}

/** Older cards show the name and the name of the father without labels. */
function findUnlabelledNames(cells: readonly Cell[]): (Found | undefined)[] {
  const title = cells.findLastIndex(({ text }) => /income|tax dep|govt|of india/i.test(text));
  const end = cells.findIndex(({ text }, index) => index > title && readDate(text));
  if (title < 0 || end < 0) return [];
  return cells.slice(title + 1, end).flatMap(({ text, confidence }) => {
    const value = text === text.toUpperCase() ? readName(text) : undefined;
    return value === undefined ? [] : [{ value, confidence }];
  });
}

const FATHER = /\bfather'?\s?.{0,2}s?\s+name\b/i;

function findNameAboveFather(cells: readonly Cell[]): Found | undefined {
  const label = cells.find(({ text }) => FATHER.test(text));
  const [next] = label ? cellsAbove(cells, label) : [];
  const value = next && readName(next.text);
  return value === undefined ? undefined : { value, confidence: next!.confidence };
}

const AFTER_NAME = /\b(?:father|mother|incorporation|formation)\b/i;
const AFTER_FATHER = /\bbirth\b/i;

/** Long names continue on a second line, right above the label that always follows. */
function addSecondLine(
  cells: readonly Cell[],
  name: Found | undefined,
  read: (text: string, confidence: number) => string | undefined,
  nextLabel: RegExp,
): Found | undefined {
  const cell = name && cells.find(({ text, confidence }) => read(text, confidence) === name.value);
  const [second, label] = cell ? cellsBelow(cells, cell) : [];
  if (!name || !second || !label || !nextLabel.test(label.text)) return name;
  const more =
    second.text === second.text.toUpperCase() ? read(second.text, second.confidence) : undefined;
  if (more === undefined) return name;
  const confidence = Math.min(name.confidence, second.confidence);
  return { value: `${name.value} ${more}`, confidence };
}

export function readPan(
  cells: readonly Cell[],
): Partial<Record<keyof PanFields, Found | undefined>> {
  const number = findCode(cells, PATTERN);
  // The fourth letter is a P for persons.
  const isCompany = number !== undefined && number.value[3] !== 'P';
  const readHolder = isCompany ? readCompanyName : readLabelledName;
  const fatherName = addSecondLine(
    cells,
    findValue(cells, FATHER, readLabelledName),
    readLabelledName,
    AFTER_FATHER,
  );
  const own = cells.filter(({ text }) => !/father|mother|पिता/i.test(text));
  const name = addSecondLine(
    cells,
    findValue(own, /\bname\b/i, readHolder),
    readHolder,
    AFTER_NAME,
  );
  // The small label may be unreadable, but the name is still above the next one.
  const above = name ? undefined : findNameAboveFather(cells);
  const [first, second] = name || fatherName ? [] : findUnlabelledNames(cells);
  return {
    number,
    name: name ?? above ?? first,
    fatherName: fatherName ?? second,
    dateOfBirth: findDate(cells),
  };
}
