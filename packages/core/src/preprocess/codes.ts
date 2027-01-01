import type { Size } from './geometry';

const INK = 128;
/** The image is searched in squares of this share of its longer side. */
const BLOCK = 1 / 64;
const MIN_BLOCK = 8;
/** Smaller squares may be a Chinese character or an icon. */
const MIN_SIDE = 40;
/** How often black and white alternate along each row and column of a code. */
const MIN_CHANGES = 12;
/** Width divided by height. The code may be slightly distorted. */
const MIN_RATIO = 0.85;
/** Share of rows and columns that must look like a code. Some edges are not straight. */
const MIN_REGULAR = 0.9;
/** White space that is added around a code, because its edges are soft. */
const MARGIN = 2;

interface Area {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

type Grey = Uint8Array | Uint8ClampedArray;

/** Ink and changes between black and white along one line of pixels. */
function measure(
  grey: Grey,
  start: number,
  step: number,
  count: number,
): { ink: number; changes: number } {
  let ink = 0;
  let changes = 0;
  let previous = false;
  for (let n = 0, i = start; n < count; n += 1, i += step) {
    const isInk = grey[i]! < INK;
    if (isInk) ink += 1;
    if (n > 0 && isInk !== previous) changes += 1;
    previous = isInk;
  }
  return { ink: ink / count, changes };
}

/** Finds blocks in which black and white alternate in both directions. */
function findBusyBlocks(grey: Grey, { width }: Size, block: number, grid: Size): Uint8Array {
  const busy = new Uint8Array(grid.width * grid.height);
  const pixels = block * block;
  for (let row = 0; row < grid.height; row += 1) {
    for (let column = 0; column < grid.width; column += 1) {
      const start = row * block * width + column * block;
      let ink = 0;
      let level = 0;
      let upright = 0;
      // One pass, because this looks at every pixel of the page.
      for (let y = 0; y < block; y += 1) {
        let previous = 0;
        for (let x = 0, i = start + y * width; x < block; x += 1, i += 1) {
          const isInk = grey[i]! < INK ? 1 : 0;
          ink += isInk;
          if (x > 0) level += isInk ^ previous;
          if (y > 0) upright += isInk ^ (grey[i - width]! < INK ? 1 : 0);
          previous = isInk;
        }
      }
      const isMixed = ink > pixels * 0.15 && ink < pixels * 0.85;
      // Sides of a module may be as long as a block.
      if (isMixed && level > block * 0.5 && upright > block * 0.5) {
        busy[row * grid.width + column] = 1;
      }
    }
  }
  return busy;
}

/** Puts connected busy blocks together. */
function joinBlocks(busy: Uint8Array, grid: Size): Area[] {
  const areas: Area[] = [];
  for (const [first, isBusy] of busy.entries()) {
    if (isBusy === 0) continue;
    busy[first] = 0;
    const queue = [first];
    const area = { x0: grid.width, y0: grid.height, x1: 0, y1: 0 };
    for (const i of queue) {
      const x = i % grid.width;
      const y = Math.floor(i / grid.width);
      area.x0 = Math.min(area.x0, x);
      area.x1 = Math.max(area.x1, x + 1);
      area.y0 = Math.min(area.y0, y);
      area.y1 = Math.max(area.y1, y + 1);
      const neighbours = [
        x > 0 ? i - 1 : -1,
        x < grid.width - 1 ? i + 1 : -1,
        i - grid.width,
        y < grid.height - 1 ? i + grid.width : -1,
      ];
      for (const next of neighbours) {
        if (next < 0 || busy[next] === 0) continue;
        busy[next] = 0;
        queue.push(next);
      }
    }
    areas.push(area);
  }
  return areas;
}

/** Cuts off white rows and columns, and checks that the rest is a code. */
function fitCode(grey: Grey, width: number, area: Area): Area | undefined {
  const { x0, y0 } = area;
  let { x1, y1 } = area;
  let [left, top] = [x0, y0];
  const rowAt = (y: number) => measure(grey, y * width + left, 1, x1 - left);
  const columnAt = (x: number) => measure(grey, top * width + x, width, y1 - top);
  const isEmpty = ({ ink }: { ink: number }): boolean => ink < 0.15;
  while (top < y1 && isEmpty(rowAt(top))) top += 1;
  while (y1 > top && isEmpty(rowAt(y1 - 1))) y1 -= 1;
  while (left < x1 && isEmpty(columnAt(left))) left += 1;
  while (x1 > left && isEmpty(columnAt(x1 - 1))) x1 -= 1;

  const [wide, tall] = [x1 - left, y1 - top];
  if (Math.min(wide, tall) < Math.max(MIN_SIDE, Math.max(wide, tall) * MIN_RATIO)) return undefined;
  // Between the lines of a text there are white rows, but not in a code.
  const isRegular = (lines: { ink: number; changes: number }[]): boolean => {
    const regular = lines.filter(
      ({ ink, changes }) => ink > 0.2 && ink < 0.8 && changes >= MIN_CHANGES,
    );
    return regular.length >= lines.length * MIN_REGULAR;
  };
  const rows = Array.from({ length: tall }, (_, i) => rowAt(top + i));
  const columns = Array.from({ length: wide }, (_, i) => columnAt(left + i));
  return isRegular(rows) && isRegular(columns) ? { x0: left, y0: top, x1, y1 } : undefined;
}

/**
 * Removes QR codes and similar squares. They hold no letters, but the engine
 * reads some into them and adds these to the lines of text on the same height.
 * Works in place on a clean page with dark text.
 */
export function removeCodes(grey: Grey, { width, height }: Size): void {
  const block = Math.max(MIN_BLOCK, Math.round(Math.max(width, height) * BLOCK));
  const grid = { width: Math.floor(width / block), height: Math.floor(height / block) };
  for (const area of joinBlocks(findBusyBlocks(grey, { width, height }, block, grid), grid)) {
    const code = fitCode(grey, width, {
      x0: Math.max(0, (area.x0 - 1) * block),
      y0: Math.max(0, (area.y0 - 1) * block),
      x1: Math.min(width, (area.x1 + 1) * block),
      y1: Math.min(height, (area.y1 + 1) * block),
    });
    if (!code) continue;
    const left = Math.max(0, code.x0 - MARGIN);
    const right = Math.min(width, code.x1 + MARGIN);
    const bottom = Math.min(height, code.y1 + MARGIN);
    for (let y = Math.max(0, code.y0 - MARGIN); y < bottom; y += 1) {
      grey.fill(255, y * width + left, y * width + right);
    }
  }
}
