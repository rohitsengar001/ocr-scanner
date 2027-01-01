import type { EngineResult } from '../engine/types';
import { isAadhaarNumber, readAadhaar } from './aadhaar';
import { findGaps, toCells, type Cell } from './layout';
import { isPanNumber, readPan } from './pan';
import { DOCUMENT_TYPES, type DocumentAnnotation, type DocumentType } from './types';
import type { Found } from './values';
import { isVoterIdNumber, readVoterId } from './voter-id';

interface DocumentReader {
  /** Printed words that only this document has. */
  title: RegExp;
  /** The heading of the card itself. Forms that ask for the number do not have it. */
  heading: RegExp;
  /**
   * Tells whether the fields belong together, in case the title is unreadable.
   * A number alone is no proof: bills show the PAN of the seller, too.
   */
  typical: (fields: FoundFields) => boolean;
  read: (cells: readonly Cell[]) => FoundFields;
  isNumber: (number: string) => boolean;
}

type FoundFields = Partial<Record<string, Found | undefined>>;

const READERS: Readonly<Record<DocumentType, DocumentReader>> = {
  aadhaar: {
    title: /\baadhaar\b|unique identification|uidai|आधार|विशिष्ट पहचान|enrolment no/i,
    heading: /government of india|unique identification|भारत सरकार|विशिष्ट पहचान/i,
    typical: ({ number, name, nameLocal, dateOfBirth, yearOfBirth, gender, address }) => {
      if (!number) return false;
      const others = [name ?? nameLocal, dateOfBirth ?? yearOfBirth, gender, address];
      const found = others.filter((field) => field !== undefined).length;
      // One in ten long numbers has a correct check digit by chance.
      return found >= (isAadhaarNumber(number.value) ? 2 : 3);
    },
    read: readAadhaar,
    isNumber: isAadhaarNumber,
  },
  pan: {
    title: /income\s?tax|permanent\s?account|आयकर|स्थायी लेखा/i,
    heading: /income\s?tax|permanent\s?account|आयकर|स्थायी लेखा/i,
    typical: ({ number, dateOfBirth }) => Boolean(number && dateOfBirth),
    read: readPan,
    isNumber: isPanNumber,
  },
  voterId: {
    title: /election\s?commission|elector|निर्वाचन|निर्वाचक|मतदाता/i,
    heading: /election\s?commission|elector'?s? photo|निर्वाचन/i,
    typical: ({ number, name, gender }) => Boolean(number && name && gender),
    read: readVoterId,
    isNumber: isVoterIdNumber,
  },
};

interface Candidate {
  type: DocumentType;
  fields: FoundFields;
  /** Grows with the signs for this type. */
  evidence: number;
  /** Number of fields. */
  found: number;
}

/** Finds all documents that the cells may show, the most likely one first. */
function findCandidates(cells: readonly Cell[], types: readonly DocumentType[]): Candidate[] {
  return (
    types
      .map((type) => {
        const { title, typical, read } = READERS[type];
        const fields = read(cells);
        const evidence =
          (cells.some(({ text }) => title.test(text)) ? 2 : 0) + (typical(fields) ? 2 : 0);
        const found = Object.values(fields).filter((field) => field !== undefined).length;
        return { type, fields, evidence, found };
      })
      // Articles and letters mention these documents, too.
      .filter(({ evidence, found, fields }) => evidence > 0 && (fields['number'] ?? found > 1))
      .sort((a, b) => b.evidence - a.evidence || b.found - a.found)
  );
}

/** Finds documents whose heading and number are among the cells. */
function findCards(cells: readonly Cell[]): Candidate[] {
  return findCandidates(cells, DOCUMENT_TYPES).filter(
    ({ type, fields }) =>
      fields['number'] && cells.some(({ text }) => READERS[type].heading.test(text)),
  );
}

function toAnnotation({ type, fields }: Candidate): DocumentAnnotation {
  const entries = Object.entries(fields).flatMap(([name, field]) =>
    field ? [[name, field] as const] : [],
  );
  const number = fields['number']?.value;
  // The readers return exactly the fields of their type.
  return {
    type,
    fields: Object.fromEntries(entries.map(([name, { value }]) => [name, value])),
    confidence: Object.fromEntries(entries.map(([name, { confidence }]) => [name, confidence])),
    ...(number !== undefined &&
      !number.startsWith('XXXX') && { isNumberValid: READERS[type].isNumber(number) }),
  };
}

/** Numbers that differ in up to this many places are the same with a reading mistake. */
const MAX_MISTAKES = 2;

/** Tells whether two parts of an image show one document, such as its front and back. */
function isSameDocument(a: Candidate, b: Candidate): boolean {
  if (a.type !== b.type) return false;
  const first = a.fields['number']?.value;
  const second = b.fields['number']?.value;
  if (first === undefined || second === undefined) return true;
  if (first.length !== second.length) return false;
  const mistakes = Array.from(first).filter(
    (char, index) => char !== second[index] && char !== 'X' && second[index] !== 'X',
  );
  return mistakes.length <= MAX_MISTAKES;
}

/**
 * Splits an image that shows several documents into the cells of each one.
 * A gap counts if there are different documents on both sides, and the best
 * one keeps the most fields together.
 */
function splitDocuments(cells: readonly Cell[]): (readonly Cell[])[] {
  let best: { found: number; parts: (readonly Cell[])[] } | undefined;
  for (const parts of findGaps(cells)) {
    const [before, after] = [findCards(parts[0]), findCards(parts[1])];
    if (!before.some((a) => after.some((b) => !isSameDocument(a, b)))) continue;
    const found = [...before, ...after].reduce((sum, card) => sum + card.found, 0);
    if (!best || found > best.found) best = { found, parts };
  }
  return best ? joinParts(best.parts.flatMap(splitDocuments)) : [cells];
}

/** Puts the front and the back of a document together if another one is between them. */
function joinParts(parts: readonly (readonly Cell[])[]): (readonly Cell[])[] {
  const joined: { cells: readonly Cell[]; best: Candidate | undefined }[] = [];
  for (const cells of parts) {
    const [best] = findCards(cells);
    const same = joined.find((item) => item.best && best && isSameDocument(item.best, best));
    if (same) same.cells = [...same.cells, ...cells];
    else joined.push({ cells, best });
  }
  return joined.map((item) => item.cells);
}

/** Finds the documents in an image, and reads their fields. The clearest one comes first. */
export function readDocuments(
  result: EngineResult,
  types: readonly DocumentType[],
): DocumentAnnotation[] {
  return splitDocuments(toCells(result))
    .flatMap((cells) => findCandidates(cells, types).slice(0, 1))
    .sort((a, b) => b.evidence - a.evidence || b.found - a.found)
    .map(toAnnotation);
}
