import type { EngineResult, EngineWord } from '../engine/types';
import { hasSpaceBetween, heightOf } from '../spacing';

/** Words that belong together, with their place on the upright card. */
export interface Cell {
  text: string;
  confidence: number;
  left: number;
  right: number;
  top: number;
  bottom: number;
}

/** A gap of this many line heights separates two cells of a line. */
const CELL_GAP = 1.5;

/** Finds the direction of the text, because a photo may be tilted or turned. */
function findDirection(words: readonly EngineWord[]): { cos: number; sin: number } {
  let x = 0;
  let y = 0;
  for (const { box } of words) {
    x += box[1].x - box[0].x;
    y += box[1].y - box[0].y;
  }
  const length = Math.hypot(x, y);
  return length === 0 ? { cos: 1, sin: 0 } : { cos: x / length, sin: y / length };
}

/** Makes digits of Indian scripts and typographic quotes easy to compare. */
function normalise(text: string): string {
  return text
    .replace(/[\u0966-\u0d6f]/g, (char) => {
      // The digits of these scripts are at the same place of each block.
      const digit = (char.charCodeAt(0) - 0x0966) % 0x80;
      return digit < 10 ? String(digit) : char;
    })
    .replace(/[\u2018\u2019\u02bc`]/g, "'");
}

/** A single sign that is this much higher than its neighbours is not a letter. */
const PICTURE_HEIGHT = 1.8;

/** Removes signs that stand for a part of the photo, such as an O for the head. */
function withoutPictures(words: readonly EngineWord[]): readonly EngineWord[] {
  const heights = words
    .filter(({ text }) => text.length > 1)
    .map((word) => heightOf([word]))
    .sort((a, b) => a - b);
  const usual = heights[Math.floor(heights.length / 2)];
  if (usual === undefined) return words;
  return words.filter((word) => word.text.length > 1 || heightOf([word]) < usual * PICTURE_HEIGHT);
}

/** Splits all lines into cells, from top to bottom. */
export function toCells(result: EngineResult): Cell[] {
  const lines = result.blocks
    .flatMap(({ paragraphs }) => paragraphs.flatMap((paragraph) => paragraph.lines))
    .filter(({ words }) => words.length > 0);
  const { cos, sin } = findDirection(lines.flatMap(({ words }) => words));

  const cells: Cell[] = [];
  for (const line of lines) {
    const words = withoutPictures(line.words);
    const height = heightOf(words);
    let cell: Cell | undefined;
    let sum = 0;
    let count = 0;
    words.forEach((word, index) => {
      const xs = word.box.map(({ x, y }) => x * cos + y * sin);
      const ys = word.box.map(({ x, y }) => y * cos - x * sin);
      const place = {
        left: Math.min(...xs),
        right: Math.max(...xs),
        top: Math.min(...ys),
        bottom: Math.max(...ys),
      };
      if (!cell || place.left - cell.right > height * CELL_GAP) {
        cell = { text: word.text, confidence: word.confidence, ...place };
        cells.push(cell);
        [sum, count] = [word.confidence, 1];
        return;
      }
      const hasSpace = hasSpaceBetween(words[index - 1]!, word, height);
      [sum, count] = [sum + word.confidence, count + 1];
      cell.text += (hasSpace ? ' ' : '') + word.text;
      cell.confidence = sum / count;
      cell.left = Math.min(cell.left, place.left);
      cell.right = Math.max(cell.right, place.right);
      cell.top = Math.min(cell.top, place.top);
      cell.bottom = Math.max(cell.bottom, place.bottom);
    });
  }
  for (const cell of cells) cell.text = normalise(cell.text);
  return cells.sort((a, b) => a.top + a.bottom - b.top - b.bottom);
}

const centreOf = ({ top, bottom }: Cell): number => (top + bottom) / 2;

function sharesColumn(a: Cell, b: Cell): boolean {
  return Math.min(a.right, b.right) > Math.max(a.left, b.left);
}

/** Cells under the given one, from near to far. */
export function cellsBelow(cells: readonly Cell[], from: Cell): Cell[] {
  return cells.filter(
    (cell) => cell !== from && centreOf(cell) > from.bottom && sharesColumn(cell, from),
  );
}

/** Cells above the given one, from near to far. */
export function cellsAbove(cells: readonly Cell[], from: Cell | undefined): Cell[] {
  if (!from) return [];
  return cells
    .filter((cell) => cell !== from && centreOf(cell) < from.top && sharesColumn(cell, from))
    .reverse();
}

/** The next cell on the same line. */
export function cellAfter(cells: readonly Cell[], from: Cell): Cell | undefined {
  return cells
    .filter(
      (cell) =>
        cell.left >= from.right && centreOf(cell) > from.top && centreOf(cell) < from.bottom,
    )
    .sort((a, b) => a.left - b.left)[0];
}

/** Words that are less certain may be stains in the gap between two cards. */
const CLEAR = 0.5;
/** More gaps than this are only the space between lines. */
const MAX_GAPS = 12;

/** Finds the places where the cells can be split into two parts, widest gap first. */
export function findGaps(cells: readonly Cell[]): [before: Cell[], after: Cell[]][] {
  const clear = cells.filter(({ confidence }) => confidence >= CLEAR);
  const gaps = (
    [
      ['left', 'right'],
      ['top', 'bottom'],
    ] as const
  ).flatMap(([start, end]) => {
    let reach = -Infinity;
    return [...clear]
      .sort((a, b) => a[start] - b[start])
      .flatMap((cell) => {
        const gap = { start, end, size: cell[start] - reach, at: (cell[start] + reach) / 2 };
        reach = Math.max(reach, cell[end]);
        return gap.size > 0 && Number.isFinite(gap.size) ? [gap] : [];
      });
  });
  return gaps
    .sort((a, b) => b.size - a.size)
    .slice(0, MAX_GAPS)
    .map(({ start, end, at }) => {
      const isBefore = (cell: Cell): boolean => cell[start] + cell[end] < at * 2;
      return [cells.filter(isBefore), cells.filter((cell) => !isBefore(cell))];
    });
}
