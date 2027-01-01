import { INK } from './coverage';
import type { Box } from './reading';
import type { ImagePreview } from './types';

/** A gap of this many line heights separates two columns. */
const COLUMN_GAP = 1.8;
/** Cells are short. The lines of a text in columns are longer than this. */
const CELL_WIDTH = 8;
/** Fewer rows may be a heading with a date next to it. */
const MIN_ROWS = 2;
/** Preview rows with fewer dark pixels do not belong to a line. */
const MIN_INK = 2;
/** Bands below this share of the usual height are not lines. */
const MARK_HEIGHT = 0.6;
/** Lower lines are specks or rules. */
const MIN_HEIGHT = 4;

/** Lines and columns of a grid are longer than this share of the image. */
const RULE_LENGTH = 0.2;

type Span = readonly [start: number, end: number];

/** Joins neighbouring parts of a line, unless the gap is as wide as between columns. */
function joinCells(parts: readonly Span[], height: number): Span[] {
  const cells: [number, number][] = [];
  for (const [start, end] of [...parts].sort((a, b) => a[0] - b[0])) {
    const last = cells.at(-1);
    if (last && start - last[1] < height * COLUMN_GAP) last[1] = Math.max(last[1], end);
    else cells.push([start, end]);
  }
  return cells;
}

/** Counts rows with cells, and rows of a text that is set in columns. */
class RowCounter {
  #cells = 0;
  #columns = 0;

  add(parts: readonly Span[], height: number): void {
    const cells = joinCells(parts, height);
    if (cells.length < 2) return;
    const shortest = Math.min(...cells.map(([start, end]) => end - start));
    if (shortest < height * CELL_WIDTH) this.#cells += 1;
    else this.#columns += 1;
  }

  /** The last lines of paragraphs are short, too, so some of them prove nothing. */
  isTable(): boolean {
    return this.#cells >= MIN_ROWS && this.#cells > this.#columns * 2;
  }
}

/** Finds the dark pixels without the lines of a grid, and tells whether there is one. */
function findInk({ grey, width, height }: ImagePreview): { ink: Uint8Array; hasGrid: boolean } {
  const ink = Uint8Array.from(grey, (value) => (value < INK ? 1 : 0));
  const rules: number[] = [];
  const search = (lines: number, length: number, at: (line: number, i: number) => number): void => {
    for (let line = 0; line < lines; line += 1) {
      let start = 0;
      for (let i = 0; i <= length; i += 1) {
        if (i < length && ink[at(line, i)] === 1) continue;
        if (i - start > length * RULE_LENGTH) {
          for (let j = start; j < i; j += 1) rules.push(at(line, j));
        }
        start = i + 1;
      }
    }
  };
  search(width, height, (x, y) => y * width + x);
  const hasGrid = rules.length > 0;
  search(height, width, (y, x) => y * width + x);
  for (const index of rules) ink[index] = 0;
  return { ink, hasGrid };
}

interface Band {
  height: number;
  ink: number;
  parts: Span[];
}

/** Splits the page into bands of ink with white space between them. */
function findBands(dark: Uint8Array, width: number, height: number): Band[] {
  const bands: Band[] = [];
  let columns = new Uint8Array(width);
  let start = -1;
  let total = 0;
  for (let y = 0; y <= height; y += 1) {
    let ink = 0;
    for (let x = 0; y < height && x < width; x += 1) {
      if (dark[y * width + x] === 0) continue;
      ink += 1;
      columns[x] = 1;
    }
    if (ink >= MIN_INK) {
      if (start < 0) start = y;
      total += ink;
      continue;
    }
    if (start >= 0 && y - start >= MIN_HEIGHT) {
      const parts: Span[] = [];
      columns.forEach((isInk, x) => {
        if (isInk) parts.push([x, x + 1]);
      });
      bands.push({ height: y - start, ink: total, parts });
    }
    start = -1;
    total = 0;
    columns = new Uint8Array(width);
  }
  return bands;
}

/** The height of the band in which the average dark pixel lies. */
function typicalHeight(bands: readonly Band[]): number {
  const sorted = [...bands].sort((a, b) => a.height - b.height);
  const half = sorted.reduce((sum, { ink }) => sum + ink, 0) / 2;
  let ink = 0;
  return sorted.find((band) => (ink += band.ink) >= half)?.height ?? 0;
}

/** Finds a table, a bill or a form, with or without lines between the columns. */
export function findTableLayout(preview: ImagePreview): 'grid' | 'rows' | undefined {
  const { ink, hasGrid } = findInk(preview);
  const bands = findBands(ink, preview.width, preview.height);
  const height = typicalHeight(bands);
  const counter = new RowCounter();
  for (const band of bands) {
    // Vowel signs below the letters form bands of their own, with wide gaps.
    if (band.height >= height * MARK_HEIGHT) counter.add(band.parts, band.height);
  }
  if (!counter.isTable()) return undefined;
  return hasGrid ? 'grid' : 'rows';
}

/** Tells whether the lines, given by the boxes of their words, are rows of a table. */
export function areTableRows(lines: readonly (readonly Box[])[]): boolean {
  const counter = new RowCounter();
  for (const words of lines) {
    const heights = words.map(({ y0, y1 }) => y1 - y0).sort((a, b) => a - b);
    const height = heights[Math.floor(heights.length / 2)] ?? 0;
    counter.add(
      words.map(({ x0, x1 }) => [x0, x1]),
      height,
    );
  }
  return counter.isTable();
}
