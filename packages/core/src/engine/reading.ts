import type { Line, Page } from 'tesseract.js';

import type { Vertex } from '../types';
import type { ScriptProfile } from './scripts';
import { areTableRows } from './table';
import type { EngineLine, EngineResult, EngineWord, Quad } from './types';

const DEFAULT_READABLE = 0.7;
/** Line heights that suit most models. */
const LINE_HEIGHTS = [30, 24];
/** Which size brings a missed line back is unpredictable. */
const MORE_LINE_HEIGHTS = [30, 24, 20, 38, 17];
/** From this confidence on, neither other scripts nor other sizes are tried. */
export const CONVINCING = 0.85;
/** Lines below this confidence may be in another script. */
const DOUBTFUL = 0.7;
/** Lines below this share of the usual height may be stray marks. */
const STRAY_HEIGHT = 0.5;
const FRAGMENT_HEIGHT = 0.6;
const SHADOW_HEIGHT = 3;
/** Lines below this confidence are not text, if the rest of the page is clear. */
const NONSENSE = 0.3;
/** Fewer letters say little about the quality of a page. */
const MIN_LETTERS = 8;
/** Specks are often taken for a few letters. */
const SHORT = 5;
/** Enough letters to recognise a script. */
const SAMPLE_LETTERS = 30;
/** Lines that share this much of their area are at the same place. */
const SAME_PLACE = 0.6;
/** Another reading must be better by this much, because confidences are not exact. */
const CLEARLY_BETTER = 0.15;
/** A page has room for this many closer looks at single lines. */
const MAX_PARTS = 12;
/** Areas without a line that are read again on one page. */
const MAX_MISSED = 8;
/** Letters of one word are closer together than this many line heights. */
const LETTER_GAP = 0.5;
/** A gap of this many letter heights separates two columns. */
const WIDE_GAP = 1.5;
/** A line that shares less of its area with others was skipped by them. */
const SKIPPED = 0.2;

export interface Box {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** The result of one recognition, with an estimate of its quality. */
export interface Reading {
  result: EngineResult;
  profile: ScriptProfile;
  /** Average confidence from 0 to 1, in which long words count more. */
  confidence: number;
  /** Grows with the amount of text and strongly with the confidence. */
  score: number;
  /** Number of recognised characters. */
  letters: number;
  /** Number of tiny lines, which are mostly pieces of larger letters. */
  fragments: number;
  /** Typical height of a line in pixels of the whole image. */
  lineHeight: number;
  /** Set if most of the text was read sideways. */
  isSideways?: boolean;
  /** Set if the lines are rows of a table without borders. */
  isTable?: boolean;
}

function lettersOf(word: EngineWord): number {
  return word.text.trim().length;
}

function linesOf(result: EngineResult): EngineLine[] {
  return result.blocks.flatMap(({ paragraphs }) => paragraphs.flatMap(({ lines }) => lines));
}

function rateLine(line: EngineLine): { letters: number; confidence: number } {
  let letters = 0;
  let sum = 0;
  for (const word of line.words) {
    letters += lettersOf(word);
    sum += lettersOf(word) * word.confidence;
  }
  return { letters, confidence: letters === 0 ? 0 : sum / letters };
}

/**
 * Tells after which words the engine sees a space. It splits some scripts into
 * very short words, and only the text of the whole line shows the real spaces.
 */
function findSpaces(line: string, words: readonly string[]): (boolean | undefined)[] {
  let position = 0;
  return words.map((word) => {
    const start = line.indexOf(word, position);
    if (start < 0) return undefined;
    position = start + word.length;
    // Invisible marks for the writing direction may come first.
    return /^[\u200e\u200f]*(?:\s|$)/.test(line.slice(position));
  });
}

function rate(
  result: EngineResult,
  profile: ScriptProfile,
): Pick<Reading, 'letters' | 'confidence' | 'score'> {
  let letters = 0;
  let sum = 0;
  let score = 0;
  for (const word of linesOf(result).flatMap(({ words }) => words)) {
    const length = lettersOf(word);
    const confidence = Math.max(0, word.confidence - (profile.overrated ?? 0));
    letters += length;
    sum += length * word.confidence;
    score += length * confidence ** 2;
  }
  return { letters, confidence: letters === 0 ? 0 : sum / letters, score };
}

/** The line height of the average character, so that small specks hardly count. */
function typicalHeight(lines: readonly Line[]): number {
  const sorted = lines
    .map(({ bbox, text }) => ({ height: bbox.y1 - bbox.y0, letters: text.trim().length }))
    .sort((a, b) => a.height - b.height);
  const half = sorted.reduce((sum, { letters }) => sum + letters, 0) / 2;
  let letters = 0;
  return sorted.find((line) => (letters += line.letters) >= half)?.height ?? 0;
}

/** Scripts that may be written from top to bottom with upright letters. */
const VERTICAL_SCRIPTS = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u;
/** Even the narrowest line with this many letters is wider than high. */
const MIN_SIDEWAYS_LETTERS = 3;

/**
 * Tesseract reads some lines sideways by itself. It always takes them for
 * turned clockwise, and their letters have no boxes of their own.
 */
function isSidewaysLine({ bbox, text }: Line): boolean {
  const isHigh = bbox.y1 - bbox.y0 > (bbox.x1 - bbox.x0) * 2;
  return isHigh && text.trim().length >= MIN_SIDEWAYS_LETTERS && !VERTICAL_SCRIPTS.test(text);
}

/** Converts a page of tesseract.js, and moves its boxes with `mapPoint`. */
export function toReading(
  page: Page,
  profile: ScriptProfile,
  mapPoint: (x: number, y: number) => Vertex,
): Reading {
  /** The first corner is the top left one of the text, also if it is turned. */
  const toQuad = ({ x0, y0, x1, y1 }: Box, isSideways: boolean): Quad => {
    const [a, b, c, d] = [mapPoint(x0, y0), mapPoint(x1, y0), mapPoint(x1, y1), mapPoint(x0, y1)];
    return isSideways ? [b, c, d, a] : [a, b, c, d];
  };
  const allLines = (page.blocks ?? []).flatMap(({ paragraphs }) =>
    paragraphs.flatMap(({ lines }) => lines),
  );
  const lineHeight = typicalHeight(allLines);
  const isStray = (line: Line): boolean => {
    const { bbox, confidence, text } = line;
    // Vowel and tone marks are sometimes taken for a line of their own.
    const isMark =
      profile.hasMarks === true &&
      bbox.y1 - bbox.y0 < lineHeight * STRAY_HEIGHT &&
      (confidence < 60 || text.trim().length <= 3);
    // Some lines are found twice, and one of the results is nonsense.
    const isRepeated = (): boolean =>
      allLines.some(
        (other) =>
          other !== line &&
          other.confidence > confidence + 25 &&
          coverage(bbox, other.bbox) > SAME_PLACE,
      );
    // Shadows may join the whole page into one line without any sense.
    const isShadow = confidence < 30 && bbox.y1 - bbox.y0 > lineHeight * SHADOW_HEIGHT;
    return isMark || isShadow || (confidence < 60 && isRepeated());
  };

  const lettersOfLines = (lines: readonly Line[]) =>
    lines.reduce((sum, { text }) => sum + text.trim().length, 0);
  const isSideways = lettersOfLines(allLines.filter(isSidewaysLine)) > lettersOfLines(allLines) / 2;

  const result: EngineResult = {
    blocks: (page.blocks ?? []).map((block) => ({
      paragraphs: block.paragraphs.map((paragraph) => ({
        lines: paragraph.lines
          .filter((line) => !isStray(line))
          .map((line) => {
            const isSideways = isSidewaysLine(line);
            const words = line.words.filter((word) => word.text.trim() !== '');
            const spaces = findSpaces(
              line.text,
              words.map(({ text }) => text),
            );
            return {
              words: words.map((word, index) => ({
                text: word.text,
                spaceAfter: spaces[index] ?? true,
                confidence: word.confidence / 100,
                box: toQuad(word.bbox, isSideways),
                symbols: word.symbols.map((symbol) => ({
                  text: symbol.text,
                  confidence: symbol.confidence / 100,
                  box: toQuad(symbol.bbox, isSideways),
                })),
              })),
            };
          }),
      })),
    })),
  };

  return {
    result,
    profile,
    ...rate(result, profile),
    fragments: allLines.filter(
      ({ bbox, text }) =>
        text.trim().length <= 2 && bbox.y1 - bbox.y0 < lineHeight * FRAGMENT_HEIGHT,
    ).length,
    lineHeight,
    ...(isSideways && { isSideways }),
  };
}

/** Real dots are wider than this share of the height of a line. */
const DOT_WIDTH = 0.08;

/** Removes dots that the engine makes up in the gap between two cells: "Item...". */
function dropLeaders({ words }: EngineLine): EngineLine {
  return {
    words: words
      .filter(({ text }) => !/^[.…]{2,}$/.test(text))
      .map((word) => {
        const dots = /[^.…]([.…]{2,})$/.exec(word.text)?.[1]?.length ?? 0;
        const symbols = word.symbols ?? [];
        const madeUp = symbols.slice(symbols.length - dots);
        const isMadeUp = madeUp.every(
          ({ box }) => Math.abs(box[1].x - box[0].x) < Math.abs(box[3].y - box[0].y) * DOT_WIDTH,
        );
        if (dots === 0 || madeUp.length < dots || !isMadeUp) return word;
        return { ...word, text: word.text.slice(0, -dots), symbols: symbols.slice(0, -dots) };
      }),
  };
}

/** Marks a reading whose lines are rows of a table. */
export function findTable(reading: Reading): Reading {
  const lines = linesOf(reading.result).map(({ words }) =>
    words.map((word) => boxOf({ words: [word] })),
  );
  if (!areTableRows(lines)) return reading;
  const result: EngineResult = {
    ...reading.result,
    blocks: reading.result.blocks.map(({ paragraphs }) => ({
      paragraphs: paragraphs.map((item) => ({ lines: item.lines.map(dropLeaders) })),
    })),
  };
  return { ...reading, ...rate(result, reading.profile), result, isTable: true };
}

/** Tells whether most of the text is clear, so that the rest may be something else. */
function isMostlyClear(result: EngineResult): boolean {
  const rated = linesOf(result).map(rateLine);
  const count = (limit: number): number =>
    rated.reduce((sum, line) => sum + (line.confidence >= limit ? line.letters : 0), 0);
  // The nonsense itself may be longer than the text of a sign.
  return count(CONVINCING) >= Math.max(MIN_LETTERS, count(NONSENSE) / 2);
}

/**
 * Finds lines of one or two unclear letters on a page that is clear otherwise.
 * They are mostly a piece of a line in another script, and would hide it.
 */
function findScraps({ result }: Reading): Set<EngineLine> {
  const scraps = linesOf(result).filter((line) => {
    const { letters, confidence } = rateLine(line);
    return line.words.length > 0 && letters < MIN_CLEAR_LETTERS && confidence < DOUBTFUL;
  });
  return new Set(isMostlyClear(result) ? scraps : []);
}

/** The areas of all lines that were really read. */
export function areasOf(reading: Reading): Box[] {
  const scraps = findScraps(reading);
  return linesOf(reading.result)
    .filter((line) => line.words.length > 0 && !scraps.has(line))
    .map(boxOf);
}

function hasUnclearLines(result: EngineResult): boolean {
  return linesOf(result)
    .map(rateLine)
    .some(({ letters, confidence }) => letters >= MIN_LETTERS && confidence < CONVINCING);
}

/** The line heights at which the page should be read again, if any. */
export function betterLineHeights(
  { confidence, profile, result }: Reading,
  hasMissedLines: boolean,
): readonly number[] {
  const { lineHeight } = profile;
  if (lineHeight !== undefined) return [lineHeight, lineHeight * 0.8];
  if (hasMissedLines) return MORE_LINE_HEIGHTS;
  return confidence < CONVINCING || hasUnclearLines(result) ? LINE_HEIGHTS : [];
}

/** Some models give even correct text a low confidence. */
export function isUnderrated({ readable = DEFAULT_READABLE }: ScriptProfile): boolean {
  return readable < DEFAULT_READABLE;
}

/** Tells whether the text makes sense, so that the page is likely upright. */
export function isReadable(reading: Reading): boolean {
  const { profile } = reading;
  const { confidence } = rate(dropNonsense(reading), profile);
  return confidence >= (profile.readable ?? DEFAULT_READABLE);
}

/**
 * Compares scripts by their own letters only. A model for another script reads
 * the numbers of a bill as well, but not its words.
 */
export function rateLetters({ result, profile }: Reading): number {
  let score = 0;
  for (const { text, confidence } of linesOf(result).flatMap(({ words }) => words)) {
    const own = Array.from(text).filter(
      (char) => profile.letters.test(char) && !/\p{N}/u.test(char),
    );
    score += own.length * Math.max(0, confidence - (profile.overrated ?? 0)) ** 2;
  }
  return score;
}

/** Tells whether the whole page is clearly written in the script of the reading. */
export function isConvincing({ result, profile, confidence }: Reading): boolean {
  if (confidence < CONVINCING) return false;
  const lines = linesOf(result);
  const text = lines.flatMap(({ words }) => words.map((word) => word.text)).join('');
  const letters = text.match(/\p{Letter}/gu) ?? [];
  const own = letters.filter((letter) => profile.letters.test(letter));
  if (own.length < letters.length / 2) return false;

  const doubtful = lines.map(rateLine).filter((line) => line.confidence < DOUBTFUL);
  return doubtful.reduce((sum, line) => sum + line.letters, 0) < text.length * 0.05;
}

/** A part of the page that is hard to read, possibly because of its script. */
export interface Sample {
  /** `undefined` stands for the whole page. */
  box?: Box;
  lineHeight: number;
  /** How well the script of the reading fits, from 0 to 1. */
  fit: number;
}

/**
 * Tells how well a script fits a text. A model for the wrong script makes up
 * digits and signs, so the share of real letters counts as well.
 */
function rateFit(lines: readonly EngineLine[], profile: ScriptProfile): number {
  const words = lines.flatMap((line) => line.words);
  // The lines of a grid are read as bars and dots in every script.
  const text = Array.from(words.map((word) => word.text.replace(/[|.]/g, '')).join(''));
  const own = text.filter((char) => profile.letters.test(char) && !/\p{N}/u.test(char));
  const { confidence } = rateLine({ words });
  if (confidence < (profile.believable ?? 0)) return 0;
  const share = own.length / Math.max(1, text.length);
  return Math.max(0, confidence - (profile.overrated ?? 0)) * share ** 2;
}

/** Uses the clearest line if it fits better, because edges are read as text, too. */
export function fitOf({ result, profile }: Reading): number {
  const lines = linesOf(result);
  const long = lines.filter((line) => rateLine(line).letters >= MIN_LETTERS);
  return Math.max(rateFit(lines, profile), ...long.map((line) => rateFit([line], profile)));
}

/** Tells whether a line was made up from an edge: "ee ————" or "____...". */
function isEdge(line: EngineLine): boolean {
  const { letters, confidence } = rateLine(line);
  const text = line.words.map((word) => word.text).join('');
  const runs = text.match(/(.)\1{2,}|[\p{P}\p{S}]{3,}/gu) ?? [];
  return confidence < NONSENSE && runs.join('').length >= letters * 0.3;
}

/** Tells whether a text runs up or down. */
function isTall({ x0, y0, x1, y1 }: Box): boolean {
  return y1 - y0 > (x1 - x0) * 2;
}

/** Shorter words may look clear in any script. */
const MIN_CLEAR_LETTERS = 3;

/**
 * Returns the longest part of a line without clear words. On forms, a label in
 * two languages and its value share a line, and every script fits the value.
 */
function findUnclearPart(line: EngineLine): EngineLine {
  let longest: EngineWord[] = [];
  let part: EngineWord[] = [];
  const count = (words: EngineWord[]) => rateLine({ words }).letters;
  for (const word of line.words) {
    const isClear = word.confidence >= CONVINCING && lettersOf(word) >= MIN_CLEAR_LETTERS;
    part = isClear ? [] : [...part, word];
    if (count(part) > count(longest)) longest = part;
  }
  return count(longest) >= MIN_CLEAR_LETTERS ? { ...line, words: longest } : line;
}

/**
 * Finds a few neighbouring lines that may be in another script. Trying all
 * scripts on these is much faster than on the whole page.
 */
export function findDoubtfulLines(reading: Reading, isDetecting: boolean): Sample | undefined {
  const { result, lineHeight, profile } = reading;
  const all = linesOf(result)
    .filter((line) => line.words.length > 0 && !(isDetecting && isEdge(line)))
    .map((line) => ({ ...rateLine(line), line, box: boxOf(line) }));
  const total = all.reduce((sum, { letters }) => sum + letters, 0);
  if (total === 0) return { lineHeight, fit: 0 };
  // Small print that runs up the side of a card makes no sense in any script.
  const level = all.filter(({ box }) => !isTall(box));
  const isLevelPage = level.reduce((sum, { letters }) => sum + letters, 0) > total / 2;
  const lines = isLevelPage ? level : all;

  // Edges and stains must not start a search through all scripts of the world.
  const limit = isDetecting ? DOUBTFUL : CONVINCING;
  const doubtful = lines.filter(({ confidence }) => confidence < limit);
  const doubtfulLetters = doubtful.reduce((sum, { letters }) => sum + letters, 0);
  if (isDetecting && doubtfulLetters < Math.max(MIN_LETTERS / 2, total * 0.05)) return undefined;
  const parts = doubtful.map((item) => {
    const line = findUnclearPart(item.line);
    return { ...item, line, letters: rateLine(line).letters, box: boxOf(line) };
  });
  const longest = [...parts].sort((a, b) => b.letters - a.letters)[0];
  if (!longest) return undefined;

  const sample = [longest];
  let { box, letters } = longest;
  const position = lines.findIndex(({ line }) => line.words.includes(longest.line.words[0]!));
  for (const { line } of lines.slice(position + 1)) {
    const next = parts.find((part) => line.words.includes(part.line.words[0]!));
    if (!next || letters >= SAMPLE_LETTERS) break;
    const shared = Math.min(box.x1, next.box.x1) - Math.max(box.x0, next.box.x0);
    const isBelow = next.box.y0 > box.y0 && shared > 0;
    if (!isBelow) break;
    sample.push(next);
    letters += next.letters;
    box = {
      x0: Math.min(box.x0, next.box.x0),
      y0: box.y0,
      x1: Math.max(box.x1, next.box.x1),
      y1: Math.max(box.y1, next.box.y1),
    };
  }
  // A part of a long line is enough.
  const width = (box.x1 - box.x0) * Math.min(1, SAMPLE_LETTERS / longest.letters);
  return {
    box: { ...box, x1: box.x0 + width },
    lineHeight: longest.box.y1 - longest.box.y0,
    fit: rateFit(
      sample.map(({ line }) => line),
      profile,
    ),
  };
}

function boxOf(line: EngineLine): Box {
  const points = line.words.flatMap(({ box }) => box);
  const xs = points.map(({ x }) => x);
  const ys = points.map(({ y }) => y);
  return {
    x0: Math.min(...xs),
    y0: Math.min(...ys),
    x1: Math.max(...xs),
    y1: Math.max(...ys),
  };
}

/** Share of the first box that is covered by the second one. */
function coverage(a: Box, b: Box): number {
  const width = Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0);
  const height = Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0);
  if (width <= 0 || height <= 0) return 0;
  return (width * height) / Math.max(1, (a.x1 - a.x0) * (a.y1 - a.y0));
}

/**
 * Returns the box of a line with the height of a usual word. A picture next to
 * the text is often read as a tall sign of the same line.
 */
function bandOf(line: EngineLine): Box {
  const boxes = line.words.map((word) => boxOf({ words: [word] }));
  const middle = (values: number[]): number =>
    values.sort((a, b) => a - b)[Math.floor(values.length / 2)]!;
  const centre = middle(boxes.map(({ y0, y1 }) => (y0 + y1) / 2));
  const half = middle(boxes.map(({ y0, y1 }) => y1 - y0)) / 2;
  return { ...boxOf(line), y0: centre - half, y1: centre + half };
}

/** Compares width and centre, because models disagree about the height of letters. */
function isSameLine(a: Box, b: Box): boolean {
  const shared = Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0);
  const widest = Math.max(a.x1 - a.x0, b.x1 - b.x0);
  const [centreA, centreB] = [(a.y0 + a.y1) / 2, (b.y0 + b.y1) / 2];
  return (
    shared > widest * SAME_PLACE &&
    centreA > b.y0 &&
    centreA < b.y1 &&
    centreB > a.y0 &&
    centreB < a.y1
  );
}

/**
 * Removes lines that were made up from edges, stains and shadows. Applies only to
 * pages with a high confidence, so that poor scans and difficult scripts keep
 * all of their text.
 */
export function dropNonsense({ result, profile }: Reading): EngineResult {
  if (isUnderrated(profile)) return result;
  if (!isMostlyClear(result)) return result;

  const isText = (line: EngineLine): boolean => {
    const { confidence } = rateLine(line);
    const { letters: count } = rateLine(line);
    if (line.words.length === 0 || confidence < NONSENSE) return false;
    if (count <= SHORT && confidence < DOUBTFUL) return false;
    const hasLetters = line.words.some(({ text }) => /[\p{L}\p{N}]/u.test(text));
    if (!hasLetters && confidence < CONVINCING) return false;
    const { x0, y0, x1, y1 } = boxOf(line);
    const isUprightBar = y1 - y0 > (x1 - x0) * 2 && rateLine(line).letters <= 2;
    return !isUprightBar || confidence >= DOUBTFUL;
  };
  return {
    ...result,
    blocks: result.blocks
      .map(({ paragraphs }) => ({
        paragraphs: paragraphs
          .map(({ lines }) => ({ lines: lines.filter(isText) }))
          .filter(({ lines }) => lines.length > 0),
      }))
      .filter(({ paragraphs }) => paragraphs.length > 0),
  };
}

/** Splits a line at wide gaps, because cards and columns may be next to each other. */
function splitAtGaps(line: EngineLine): EngineLine[] {
  const placed = line.words.map(place);
  const heights = placed.map(({ box }) => box.y1 - box.y0).sort((a, b) => a - b);
  const usual = heights[Math.floor(heights.length / 2)] ?? 0;
  const parts: EngineWord[][] = [];
  placed.forEach(({ word, box }, index) => {
    const before = placed[index - 1]?.box;
    const gap = before ? Math.max(box.x0 - before.x1, before.x0 - box.x1) : Infinity;
    if (gap > usual * WIDE_GAP) parts.push([word]);
    else parts.at(-1)!.push(word);
  });
  return parts.map((words) => ({ words }));
}

/**
 * Replaces doubtful lines with better readings of the same place, for pages
 * that contain more than one script.
 */
export function mergeLines(best: Reading, others: readonly Reading[]): Reading {
  const candidates = others.flatMap(({ result, profile }) =>
    linesOf(result)
      .filter(({ words }) => words.length > 0)
      .flatMap((line) => {
        const parts = splitAtGaps(line);
        return parts.length > 1 ? [line, ...parts] : [line];
      })
      .map((line) => ({
        line,
        box: bandOf(line),
        confidence: rateLine(line).confidence - (profile.overrated ?? 0),
      })),
  );
  const improve = (line: EngineLine): EngineLine => {
    const { confidence } = rateLine(line);
    if (line.words.length === 0 || confidence >= CONVINCING) return line;
    const box = bandOf(line);
    let chosen = { line, confidence: confidence + CLEARLY_BETTER };
    for (const candidate of candidates) {
      if (candidate.confidence > chosen.confidence && isSameLine(box, candidate.box)) {
        chosen = candidate;
      }
    }
    return chosen.line;
  };
  const improveParts = (line: EngineLine): EngineLine => {
    const improved = improve(line);
    const parts = splitAtGaps(line);
    if (improved !== line || parts.length < 2) return improved;
    return { ...line, words: parts.flatMap((part) => improve(part).words) };
  };
  const result: EngineResult = {
    ...best.result,
    blocks: best.result.blocks.map(({ paragraphs }) => ({
      paragraphs: paragraphs.map(({ lines }) => ({ lines: lines.map(improveParts) })),
    })),
  };
  return { ...best, ...rate(result, best.profile), result };
}

/** A few words of one line that make little sense in the script of the page. */
export interface DoubtfulPart extends Sample {
  box: Box;
  line: EngineLine;
  confidence: number;
}

/** Finds the parts of lines that are worth a closer look, the longest ones first. */
export function findDoubtfulParts({ result }: Reading): DoubtfulPart[] {
  return linesOf(result)
    .filter(({ words }) => words.length > 0)
    .flatMap(splitAtGaps)
    .map((part) => {
      const line = findUnclearPart(part);
      const box = bandOf(line);
      return { ...rateLine(line), line, box, lineHeight: box.y1 - box.y0, fit: 0 };
    })
    .filter(
      ({ letters, confidence, box }) =>
        letters >= MIN_CLEAR_LETTERS && confidence < DOUBTFUL && !isTall(box),
    )
    .sort((a, b) => b.letters - a.letters)
    .slice(0, MAX_PARTS);
}

/** Returns the line of a close look, if it is clearly better than the doubtful part. */
export function improvePart(
  { confidence, box }: DoubtfulPart,
  { result, profile }: Reading,
): DoubtfulPart | undefined {
  const line = linesOf(result)
    .filter(({ words }) => words.length > 0)
    .sort((a, b) => rateLine(b).letters - rateLine(a).letters)[0];
  if (!line) return undefined;
  const rated = rateLine(line);
  const better = rated.confidence - (profile.overrated ?? 0);
  const isInScript = line.words.some(({ text }) => profile.letters.test(text));
  const isBetter = better >= DOUBTFUL && better > confidence + CLEARLY_BETTER;
  if (!isInScript || !isBetter || rated.letters < MIN_CLEAR_LETTERS) return undefined;
  return { line, box, confidence: better, lineHeight: box.y1 - box.y0, fit: 0 };
}

/** Puts the words of better parts into their lines. */
export function replaceParts(
  reading: Reading,
  parts: ReadonlyMap<EngineLine, EngineLine>,
): Reading {
  if (parts.size === 0) return reading;
  const improve = (line: EngineLine): EngineLine => {
    let { words } = line;
    for (const [old, better] of parts) {
      const first = words.indexOf(old.words[0]!);
      const isHere = first >= 0 && old.words.every((word, i) => words[first + i] === word);
      if (!isHere) continue;
      const last = { ...better.words.at(-1)!, spaceAfter: old.words.at(-1)!.spaceAfter ?? true };
      const replacement = [...better.words.slice(0, -1), last];
      words = [...words.slice(0, first), ...replacement, ...words.slice(first + old.words.length)];
    }
    return { ...line, words };
  };
  const result: EngineResult = {
    ...reading.result,
    blocks: reading.result.blocks.map(({ paragraphs }) => ({
      paragraphs: paragraphs.map(({ lines }) => ({ lines: lines.map(improve) })),
    })),
  };
  return { ...reading, ...rate(result, reading.profile), result };
}

/** Something that may be text, but is not a part of any line. */
export interface MissedPart extends Sample {
  box: Box;
  /** The neighbour, if only a few letters at its end are missing. */
  cut?: EngineLine;
}

/** Tells which areas without a line are worth a closer look. */
export function findMissedParts(reading: Reading, areas: readonly Box[]): MissedPart[] {
  const { lineHeight } = reading;
  const scraps = findScraps(reading);
  const lines = linesOf(reading.result)
    .filter((line) => line.words.length > 0 && !scraps.has(line))
    // Gaps in nonsense say nothing about the real words.
    .flatMap((line) => (rateLine(line).confidence < DOUBTFUL ? [line] : splitAtGaps(line)))
    .map((line) => ({ line, box: boxOf(line) }));
  const parts = areas.flatMap((area): MissedPart[] => {
    const width = area.x1 - area.x0;
    const centre = (area.y0 + area.y1) / 2;
    const neighbour = lines.find(({ box }) => {
      const gap = Math.max(area.x0 - box.x1, box.x0 - area.x1);
      const isBeside = Math.abs(gap) < lineHeight * LETTER_GAP;
      return isBeside && centre > box.y0 && centre < box.y1;
    });
    if (neighbour && width < lineHeight * 3) {
      const { line, box } = neighbour;
      const whole = {
        x0: Math.min(box.x0, area.x0),
        y0: Math.min(box.y0, area.y0),
        x1: Math.max(box.x1, area.x1),
        y1: Math.max(box.y1, area.y1),
      };
      return [{ box: whole, cut: line, lineHeight, fit: 0 }];
    }
    const wide = { ...area, y0: area.y0 - lineHeight * 0.2, y1: area.y1 + lineHeight * 0.2 };
    const isFree = lines.every(({ box }) => coverage(wide, box) < SKIPPED);
    const isLine = isFree && width > lineHeight * 2;
    return isLine ? [{ box: area, lineHeight, fit: 0 }] : [];
  });
  return parts.slice(0, MAX_MISSED);
}

/** Returns what a closer look has found in an area without a line. */
export function readMissedPart(
  { cut }: MissedPart,
  { result, profile }: Reading,
): EngineLine | undefined {
  // The edges of the lines above and below are read as well.
  const found = linesOf(result).filter(({ words }) => words.length > 0);
  if (!cut || rateLine(cut).confidence < DOUBTFUL) {
    const clear = found.filter((line) => {
      const { letters, confidence } = rateLine(line);
      const isInScript = line.words.some(({ text }) => profile.letters.test(text));
      const isClear = confidence - (profile.overrated ?? 0) >= CONVINCING;
      return isInScript && isClear && letters >= MIN_CLEAR_LETTERS;
    });
    return clear.length === 1 ? clear[0] : undefined;
  }
  // Only the first or the last word may change, and it may only get longer.
  const complete = (old: EngineWord, word: EngineWord, isLast: boolean): EngineWord => {
    const isLonger = word.text.length > old.text.length && word.confidence >= CONVINCING;
    const isSame = isLast ? word.text.startsWith(old.text) : word.text.endsWith(old.text);
    const isText = lettersOf(old) >= MIN_CLEAR_LETTERS && /^[\p{L}\p{M}\p{N}]+$/u.test(word.text);
    return isLonger && isSame && isText ? { ...word, spaceAfter: old.spaceAfter ?? true } : old;
  };
  for (const line of found) {
    const words = [...cut.words];
    words[0] = complete(words[0]!, line.words[0]!, false);
    words.push(complete(words.pop()!, line.words.at(-1)!, true));
    if (words.some((word, i) => word !== cut.words[i])) return { ...cut, words };
  }
  return undefined;
}

/** Adds a line after the one above it. */
export function insertLine(reading: Reading, line: EngineLine): Reading {
  const box = boxOf(line);
  const centre = (box.y0 + box.y1) / 2;
  const isNear = (other: EngineLine): boolean => {
    const { x0, x1 } = boxOf(other);
    return other.words.length > 0 && Math.min(x1, box.x1) > Math.max(x0, box.x0);
  };
  const heightOf = (other: EngineLine): number => {
    const { y0, y1 } = boxOf(other);
    return (y0 + y1) / 2;
  };
  const isInside = (other: EngineLine): boolean => {
    const { x0, y0, x1, y1 } = boxOf(other);
    const [x, y] = [(x0 + x1) / 2, (y0 + y1) / 2];
    return x > box.x0 && x < box.x1 && y > box.y0 && y < box.y1;
  };
  // The new line replaces the scraps that were read in its place.
  const scraps = findScraps(reading);
  const isReplaced = (other: EngineLine): boolean => scraps.has(other) && isInside(other);
  const near = linesOf(reading.result).filter((other) => isNear(other) && !isReplaced(other));
  const above = near.filter((other) => heightOf(other) < centre);
  const below = near.filter((other) => heightOf(other) >= centre);
  const previous = above.sort((a, b) => heightOf(b) - heightOf(a))[0];
  const next = below.sort((a, b) => heightOf(a) - heightOf(b))[0];
  const place = (other: EngineLine): EngineLine[] => {
    if (isReplaced(other)) return [];
    if (other === previous) return [other, line];
    return !previous && other === next ? [line, other] : [other];
  };
  const blocks = reading.result.blocks.map(({ paragraphs }) => ({
    paragraphs: paragraphs.map(({ lines }) => ({ lines: lines.flatMap(place) })),
  }));
  if (!previous && !next) blocks.push({ paragraphs: [{ lines: [line] }] });
  const result: EngineResult = { ...reading.result, blocks };
  return { ...reading, ...rate(result, reading.profile), result };
}

/**
 * Adds clear lines at places where the rows of a table show nothing. Reading by
 * rows sometimes skips a line in larger letters, such as a total.
 */
export function addSkippedLines(rows: Reading, other: Reading): Reading {
  const areas = areasOf(rows);
  const skipped = linesOf(other.result).filter((line) => {
    if (line.words.length === 0 || rateLine(line).confidence < DOUBTFUL) return false;
    const box = boxOf(line);
    return areas.every((area) => coverage(box, area) < SKIPPED);
  });
  if (skipped.length === 0) return rows;
  const middle = (line: EngineLine): number => {
    const { y0, y1 } = boxOf(line);
    return (y0 + y1) / 2;
  };
  const lines = [...linesOf(rows.result).filter(({ words }) => words.length > 0), ...skipped];
  lines.sort((a, b) => middle(a) - middle(b));
  const result: EngineResult = { ...rows.result, blocks: [{ paragraphs: [{ lines }] }] };
  return { ...rows, ...rate(result, rows.profile), result };
}

/** Letters, digits and signs that every Latin model knows. */
const ASCII = /^[\x21-\x7e]*[\dA-Za-z][\x21-\x7e]*$/;

/** Compares narrow signs, whose boxes hardly overlap if one is a bit wider. */
function isSameSign(a: Box, b: Box): boolean {
  const height = Math.max(a.y1 - a.y0, b.y1 - b.y0);
  return (
    Math.abs(a.x0 + a.x1 - b.x0 - b.x1) / 2 < height * 0.3 &&
    Math.abs(a.y0 + a.y1 - b.y0 - b.y1) / 2 < height * 0.4
  );
}

/** A full stop of Indian scripts, which looks like the digit 1, alone or in a number. */
const DANDA_NUMBER = /^\d*[।|][\d।|]*$/;
/** The Latin model tells the digit from the full stop, even if it is not sure. */
const CLEAR_DIGIT = 0.5;

/** Amounts, dates and other text without letters. */
const NUMBER = /^[^\p{L}]*\d[^\p{L}]*$/u;
/** Pieces of a number, in which a digit may have become a full stop. */
const NUMBER_PIECE = /^[\d।॥|.,:/-]+$/;

interface PlacedWord {
  word: EngineWord;
  box: Box;
}

const place = (word: EngineWord): PlacedWord => ({ word, box: boxOf({ words: [word] }) });

/** Puts a number together that was read in pieces: "250", "." and "00". */
function joinNumbers(line: EngineLine, numbers: readonly PlacedWord[]): EngineLine {
  let words = [...line.words];
  for (const { word, box } of numbers) {
    const isPiece = (item: EngineWord): boolean =>
      NUMBER_PIECE.test(item.text) && coverage(place(item).box, box) > SAME_PLACE;
    const pieces = words.filter(isPiece);
    if (pieces.length < 2) continue;
    const first = words.indexOf(pieces[0]!);
    const joined = { ...word, spaceAfter: pieces.at(-1)!.spaceAfter ?? true };
    words = words.filter((item) => !pieces.includes(item));
    words.splice(first, 0, joined);
  }
  return { words };
}

/** Adds numbers to the row of a table in which the other script has nothing at all. */
function insertNumbers(line: EngineLine, numbers: readonly PlacedWord[]): EngineLine {
  if (line.words.length === 0) return line;
  const row = boxOf(line);
  const words = [...line.words];
  const isRightToLeft = words.length > 1 && place(words[0]!).box.x0 > place(words.at(-1)!).box.x0;
  for (const { word, box } of numbers) {
    const centre = (box.y0 + box.y1) / 2;
    const isInRow = centre > row.y0 && centre < row.y1;
    const isFree = words.every((item) => {
      const other = place(item).box;
      return other.x1 <= box.x0 || other.x0 >= box.x1;
    });
    if (!isInRow || !isFree) continue;
    const next = words.findIndex((item) => {
      const { x0 } = place(item).box;
      return isRightToLeft ? x0 < box.x0 : x0 > box.x0;
    });
    words.splice(next < 0 ? words.length : next, 0, { ...word, spaceAfter: true });
  }
  return { words };
}

/** Tells whether the page may contain Latin words or European digits. */
export function mayContainLatin({ result }: Reading): boolean {
  return linesOf(result).some(
    ({ words }) =>
      // No sentence starts with a full stop.
      DANDA_NUMBER.test(words[0]?.text ?? '') ||
      words.some(({ text, confidence }) => /[\dA-Za-z]/.test(text) || confidence < DOUBTFUL),
  );
}

/**
 * Takes Latin words and numbers from a reading in the Latin script. Models for
 * other scripts do not know the letters, and they drop digits without a lower
 * confidence: "15/08/1990" becomes "5/08/990" in Hindi text.
 */
export function addLatin(reading: Reading, latin: Reading): Reading {
  const isClear = ({ text, confidence }: EngineWord): boolean =>
    confidence >= DOUBTFUL && ASCII.test(text);
  const lines = linesOf(latin.result)
    .filter(({ words }) => words.length > 0)
    .map((line) => ({ line, box: boxOf(line), ...rateLine(line) }));
  const latinWords = lines.flatMap(({ line }) => line.words).map(place);
  const candidates = latinWords.filter(({ word }) => isClear(word));
  const numbers = latinWords.filter(
    ({ word }) => /^\d+$/.test(word.text) && word.confidence >= CLEAR_DIGIT,
  );

  const clearNumbers = latinWords.filter(
    ({ word }) => NUMBER.test(word.text) && word.confidence >= CONVINCING,
  );

  const correctWord = (word: EngineWord): EngineWord => {
    const box = boxOf({ words: [word] });
    if (DANDA_NUMBER.test(word.text)) {
      const number = numbers.find((item) => isSameSign(box, item.box))?.word;
      if (number?.text.length === word.text.length) {
        return { ...number, spaceAfter: word.spaceAfter ?? true };
      }
    }
    const found = candidates.find((candidate) => isSameLine(box, candidate.box))?.word;
    if (!found || found.text === word.text) return word;
    const areNumbers = ASCII.test(word.text) && /\d/.test(word.text) && /\d/.test(found.text);
    // Digits get lost rather than invented, so the longer number is right.
    const isBetter = areNumbers
      ? found.text.length >= word.text.length
      : found.confidence > word.confidence + (ASCII.test(word.text) ? 0 : 0.15);
    return isBetter ? { ...found, spaceAfter: word.spaceAfter ?? true } : word;
  };
  const correctLine = (line: EngineLine): EngineLine => {
    if (line.words.length === 0) return line;
    const box = boxOf(line);
    const { confidence } = rateLine(line);
    const whole = lines.find((item) => isSameLine(box, item.box));
    if (whole && whole.confidence > confidence + 0.1 && whole.line.words.every(isClear)) {
      return whole.line;
    }
    const corrected = { words: joinNumbers(line, clearNumbers).words.map(correctWord) };
    return reading.isTable ? insertNumbers(corrected, clearNumbers) : corrected;
  };
  const result: EngineResult = {
    ...reading.result,
    blocks: reading.result.blocks.map(({ paragraphs }) => ({
      paragraphs: paragraphs.map((paragraph) => ({ lines: paragraph.lines.map(correctLine) })),
    })),
  };
  return { ...reading, ...rate(result, reading.profile), result };
}
