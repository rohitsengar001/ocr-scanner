import type { Cell } from './layout';
import type { Gender, VoterIdFields } from './types';
import {
  findAddress,
  findCode,
  findValue,
  readDate,
  readGender,
  readLabelledName,
  splitAddress,
  type Found,
} from './values';

const PATTERN = 'AAA9999999';
/** Older numbers look like RJ/12/345/678901. */
const OLD_NUMBER = /\b[A-Z]{2}\/\d{1,3}\/\d{1,3}\/\d{4,7}\b/;

const RELATIONS = {
  FATHER: /\bfather'?\s?.{0,2}s?\s+name\b/i,
  MOTHER: /\bmother'?\s?.{0,2}s?\s+name\b/i,
  HUSBAND: /\bhusband'?\s?.{0,2}s?\s+name\b/i,
  OTHER: /\b(?:relation|guardian|other)'?\s?.{0,2}s?\s+name\b/i,
} as const;

/** Checks the form of a voter ID number. */
export function isVoterIdNumber(number: string): boolean {
  return /^[A-Z]{3}\d{7}$/.test(number) || new RegExp(`^${OLD_NUMBER.source}$`).test(number);
}

function findOldNumber(cells: readonly Cell[]): Found | undefined {
  for (const { text, confidence } of cells) {
    const match = OLD_NUMBER.exec(text.replace(/\s/g, ''));
    if (match) return { value: match[0], confidence };
  }
  return undefined;
}

/** Older cards show only the first letter. */
function readShortGender(text: string): Gender | undefined {
  const letter = /^\s*([MF])\s*$/.exec(text)?.[1];
  if (letter === 'M') return 'MALE';
  return letter === 'F' ? 'FEMALE' : readGender(text);
}

const readAge = (text: string): string | undefined =>
  // "Age as on 1.1.2008 : 25"
  /^(?:.*[:;]\s*)?(1[89]|[2-9]\d|1[01]\d)(?:\s*(?:years|yrs))?\s*$/i.exec(text)?.[1];

export function readVoterId(
  cells: readonly Cell[],
): Partial<Record<keyof VoterIdFields, Found | undefined>> {
  const relation = Object.entries(RELATIONS)
    .map(([value, label]) => ({ value, name: findValue(cells, label, readLabelledName) }))
    .find(({ name }) => name !== undefined);
  const own = cells.filter(({ text }) => !/father|mother|husband|relation|guardian/i.test(text));
  const dateOfBirth = findValue(cells, /\bbirth\b/i, readDate);
  return {
    number: findCode(cells, PATTERN) ?? findOldNumber(cells),
    name: findValue(own, /\bname\b/i, readLabelledName),
    relativeName: relation?.name,
    relation: relation?.name && { value: relation.value, confidence: relation.name.confidence },
    dateOfBirth,
    age: dateOfBirth ? undefined : findValue(cells, /\bage\b/i, readAge),
    gender: findValue(cells, /\b(?:sex|gender)\b|लिंग/i, readShortGender),
    ...splitAddress(findAddress(cells)),
  };
}
