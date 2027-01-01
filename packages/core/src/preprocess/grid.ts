import type { Size } from './geometry';

/** Brightness below which a pixel may belong to a line. Lines are often grey. */
const INK = 200;
/** A straight run of this share of the image is longer than strokes of letters. */
const RUN_LENGTH = 0.03;
const MIN_RUN = 24;
/** The lines of a grid cross at least this share of the image. */
const LINE_LENGTH = 0.2;
/** Thicker lines are bars or pictures. They may also drift a bit to the side. */
const LINE_THICKNESS = 0.015;
/** A frame around a text has only two upright lines. */
const MIN_UPRIGHT = 3;
const MIN_LEVEL = 2;
/** Soft edges next to a line, in pixels. */
const EDGE = 2;

/** Dark pixels in a row, on one row or column of the image. */
interface Run {
  track: number;
  start: number;
  end: number;
}

type Grey = Uint8Array | Uint8ClampedArray;

/** Finds dark pixels in a row, for every row of the image. */
function findLevelRuns(grey: Grey, { width, height }: Size): Run[][] {
  const minRun = Math.max(MIN_RUN, width * RUN_LENGTH);
  return Array.from({ length: height }, (_, track) => {
    const runs: Run[] = [];
    const row = track * width;
    let start = 0;
    for (let x = 0; x <= width; x += 1) {
      if (x < width && grey[row + x]! < INK) continue;
      if (x - start >= minRun) runs.push({ track, start, end: x });
      start = x + 1;
    }
    return runs;
  });
}

/**
 * The same for every column. It still goes through the image row by row, which
 * is several times faster than jumping from row to row.
 */
function findUprightRuns(grey: Grey, { width, height }: Size): Run[][] {
  const minRun = Math.max(MIN_RUN, height * RUN_LENGTH);
  const columns = Array.from({ length: width }, (): Run[] => []);
  const starts = new Uint32Array(width);
  for (let y = 0; y <= height; y += 1) {
    const row = y * width;
    for (let x = 0; x < width; x += 1) {
      if (y < height && grey[row + x]! < INK) continue;
      const start = starts[x]!;
      if (y - start >= minRun) columns[x]!.push({ track: x, start, end: y });
      starts[x] = y + 1;
    }
  }
  return columns;
}

/** Finds long thin lines, also if they are not quite parallel to the image. */
function findLines(runs: readonly Run[][], length: number): Run[][] {
  const tracks = runs.length;
  const lines: Run[][] = [];
  /** Lines that reach the previous track, with their last runs. */
  let open: { run: Run; line: Run[] }[] = [];
  for (const track of runs) {
    const next: typeof open = [];
    for (const run of track) {
      const touching = open.filter(
        (item) => item.run.start <= run.end && item.run.end >= run.start,
      );
      const line = touching[0]?.line ?? [];
      if (touching.length === 0) lines.push(line);
      for (const other of touching.slice(1)) {
        if (other.line === line) continue;
        line.push(...other.line.splice(0));
        for (const item of [...open, ...next]) if (item.line === other.line) item.line = line;
      }
      line.push(run);
      next.push({ run, line });
    }
    open = next;
  }
  return lines.filter((line) => {
    if (line.length === 0) return false;
    const from = line.reduce((min, run) => Math.min(min, run.start), length);
    const to = line.reduce((max, run) => Math.max(max, run.end), 0);
    const first = line.reduce((min, run) => Math.min(min, run.track), tracks);
    const last = line.reduce((max, run) => Math.max(max, run.track), 0);
    const isThin = last - first < Math.max(4, length * LINE_THICKNESS);
    return isThin && to - from >= length * LINE_LENGTH;
  });
}

/**
 * Removes the lines between the cells of a table, which disturb the recognition
 * of the letters. Works in place on a clean page with dark text.
 */
export function removeGrid(grey: Grey, size: Size): void {
  const { width, height } = size;
  const upright = findLines(findUprightRuns(grey, size), height);
  if (upright.length < MIN_UPRIGHT) return;
  const level = findLines(findLevelRuns(grey, size), width);
  if (level.length < MIN_LEVEL) return;

  const erase = (lines: readonly Run[][], tracks: number, trackStep: number, step: number) => {
    for (const { track, start, end } of lines.flat()) {
      const last = Math.min(tracks - 1, track + EDGE);
      for (let near = Math.max(0, track - EDGE); near <= last; near += 1) {
        for (let position = start; position < end; position += 1) {
          grey[near * trackStep + position * step] = 255;
        }
      }
    }
  };
  erase(upright, width, 1, width);
  erase(level, height, width, 1);
}
