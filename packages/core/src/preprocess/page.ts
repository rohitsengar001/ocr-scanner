import type { Vertex } from '../types';
import { DEFAULT_TARGET_SIZE, MAX_ENLARGEMENT, type Size } from './geometry';

/** Corners in the order top-left, top-right, bottom-right, bottom-left. */
type Corners = readonly [Vertex, Vertex, Vertex, Vertex];

type Grey = Uint8Array | Uint8ClampedArray;

/** A straight line that crosses the image: `y = start + slope * x`. */
interface Edge {
  start: number;
  slope: number;
  /** Set for the end of the image, behind which the page may go on. */
  isBorder?: boolean;
}

/** Sides are searched in a tiny copy, in which letters disappear. */
const SEARCH_SIZE = 160;
/** Lines may leave the image, as the sides of a turned card do. */
const MARGIN = 0.5;
/** Stronger differences do not make a side more likely, but they show its place. */
const MAX_CONTRAST = 16;
const MAX_FINE_CONTRAST = 60;
const MIN_CONTRAST = 4;
/** How many lines are considered for each side. */
const CANDIDATES = 7;
/** Share of a side that must be visible. */
const MIN_COVERAGE = 0.7;
const MIN_TOTAL_COVERAGE = 0.85;
/** Share of a side along which there must be paper on the inside. */
const MIN_SOLID = 0.75;
const MIN_SOLID_CONTRAST = 3;
/** Square of the visible share of all sides, from which an area is surely a page. */
const CLEAR_AREA = 0.9;
const MIN_AREA = 0.05;
const MAX_AREA = 0.96;
/** Opposite sides of a card differ in length only because of the perspective. */
const MIN_RATIO = 0.5;
/** Cuts off a little on each side, so that no edge is taken for text. */
const INSET = 0.008;
const INNER = 1 - 2 * INSET;
/** Fainter changes than this are not taken for letters. */
const MIN_LETTER_CONTRAST = 24;
/** A row of pixels shows letters if it alternates this often within this width. */
const LETTERS_TURNS = 4;
const LETTERS_WIDTH = 24;
const LETTERS_ROWS = 3;

/** Averages all pixels that fall on the same pixel of the copy. */
function shrink(grey: Grey, size: Size, target: Size): Float32Array {
  const sums = new Float32Array(target.width * target.height);
  const counts = new Uint32Array(sums.length);
  for (let y = 0; y < size.height; y += 1) {
    const row = Math.floor((y * target.height) / size.height) * target.width;
    for (let x = 0; x < size.width; x += 1) {
      const i = row + Math.floor((x * target.width) / size.width);
      sums[i]! += grey[y * size.width + x]!;
      counts[i]! += 1;
    }
  }
  return sums.map((sum, i) => sum / Math.max(1, counts[i]!));
}

/** Brightness below each pixel minus the brightness above it. */
function verticalContrast(
  grey: ArrayLike<number>,
  { width, height }: Size,
  limit: number,
): Float32Array {
  const contrast = new Float32Array(grey.length);
  for (let y = 2; y < height - 1; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const i = y * width + x;
      const below = grey[i]! + grey[i + width]!;
      const above = grey[i - width]! + grey[i - 2 * width]!;
      contrast[i] = Math.max(-limit, Math.min(limit, (below - above) / 2));
    }
  }
  return contrast;
}

function transpose(values: ArrayLike<number>, { width, height }: Size): Float32Array {
  const result = new Float32Array(values.length);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) result[x * height + y] = values[y * width + x]!;
  }
  return result;
}

/** Finds rather horizontal lines along which it gets lighter, and darker, downwards. */
function findEdges(contrast: Float32Array, { width, height }: Size): { up: Edge[]; down: Edge[] } {
  const from = -Math.round(height * MARGIN);
  const count = height - 2 * from;
  const scores = new Float32Array(count * count);
  for (let a = 0; a < count; a += 1) {
    for (let b = 0; b < count; b += 1) {
      const slope = (b - a) / (width - 1);
      if (Math.abs(slope) > 0.8) continue;
      const first = from + a + 0.5;
      // Only the part of the line that is inside the image.
      const [enter, leave] = slope < 0 ? [height, 0] : [0, height];
      const isLevel = slope === 0;
      if (isLevel && (first < 0 || first >= height)) continue;
      const start = isLevel ? 0 : Math.max(0, Math.ceil((enter - first) / slope));
      const end = isLevel ? width : Math.min(width, Math.ceil((leave - first) / slope));
      let sum = 0;
      for (let x = start; x < end; x += 1) {
        const y = Math.floor(first + slope * x);
        if (y >= 0 && y < height) sum += contrast[y * width + x]!;
      }
      scores[a * count + b] = sum;
    }
  }

  const pick = (sign: 1 | -1): Edge[] => {
    const left = scores.map((score) => score * sign);
    const edges: Edge[] = [];
    const reach = Math.max(2, Math.round(height * 0.03));
    while (edges.length < CANDIDATES) {
      let best = 0;
      for (let i = 1; i < left.length; i += 1) if (left[i]! > left[best]!) best = i;
      if (left[best]! <= 0) break;
      const a = Math.floor(best / count);
      const b = best % count;
      edges.push({ start: from + a, slope: (b - a) / (width - 1) });
      for (let y = Math.max(0, a - reach); y <= Math.min(count - 1, a + reach); y += 1) {
        for (let x = Math.max(0, b - reach); x <= Math.min(count - 1, b + reach); x += 1) {
          left[y * count + x] = 0;
        }
      }
    }
    return edges;
  };
  return { up: pick(1), down: pick(-1) };
}

/** Where a rather horizontal line meets a rather vertical one. */
function meet(row: Edge, column: Edge): Vertex {
  const y = (row.start + row.slope * column.start) / (1 - row.slope * column.slope);
  return { x: column.start + column.slope * y, y };
}

function distance(a: Vertex, b: Vertex): number {
  const [x, y] = [a.x - b.x, a.y - b.y];
  // Several times faster than `Math.hypot`, which guards against huge numbers.
  return Math.sqrt(x * x + y * y);
}

function areaOf(corners: Corners): number {
  return Math.abs(
    corners.reduce((sum, { x, y }, i) => {
      const next = corners[(i + 1) % 4]!;
      return sum + x * next.y - next.x * y;
    }, 0) / 2,
  );
}

function isPlausible([a, b, c, d]: Corners, { width, height }: Size): boolean {
  const slack = 0.02 * Math.max(width, height);
  const isInside = [a, b, c, d].every(
    ({ x, y }) => x >= -slack && y >= -slack && x <= width + slack && y <= height + slack,
  );
  if (!isInside || a.x >= b.x || d.x >= c.x || a.y >= d.y || b.y >= c.y) return false;
  const isSimilar = (one: number, other: number): boolean =>
    Math.min(one, other) >= Math.max(one, other) * MIN_RATIO;
  return (
    isSimilar(distance(a, b), distance(d, c)) &&
    isSimilar(distance(a, d), distance(b, c)) &&
    // The corners of a card are far from flat, even from the side.
    [a, b, c, d].every((corner, i, all) => {
      const [previous, next] = [all[(i + 3) % 4]!, all[(i + 1) % 4]!];
      const [ux, uy] = [previous.x - corner.x, previous.y - corner.y];
      const [vx, vy] = [next.x - corner.x, next.y - corner.y];
      const cos = (ux * vx + uy * vy) / Math.max(1, Math.hypot(ux, uy) * Math.hypot(vx, vy));
      return Math.abs(cos) < 0.65;
    })
  );
}

/** Tells for how much of a side the brightness changes in the right direction. */
function measureSide(
  contrast: Float32Array,
  { width, height }: Size,
  [from, to]: readonly [Vertex, Vertex],
  sign: number,
  isColumn: boolean,
): number {
  const steps = Math.max(8, Math.round(distance(from, to)));
  let visible = 0;
  let total = 0;
  // Corners may be round.
  for (let i = Math.ceil(steps * 0.06); i <= steps * 0.94; i += 1) {
    const x = Math.floor(from.x + ((to.x - from.x) * i) / steps + 0.5);
    const y = Math.floor(from.y + ((to.y - from.y) * i) / steps + 0.5);
    total += 1;
    for (let offset = -1; offset <= 1; offset += 1) {
      const column = isColumn ? x + offset : x;
      const row = isColumn ? y : y + offset;
      if (column < 0 || row < 0 || column >= width || row >= height) continue;
      if (contrast[row * width + column]! * sign < MIN_CONTRAST) continue;
      visible += 1;
      break;
    }
  }
  return visible / total;
}

/** Moves both ends of a rather horizontal line to where the contrast is strongest. */
function adjust(
  contrast: Float32Array,
  { width, height }: Size,
  edge: Edge,
  [from, to]: readonly [number, number],
  sign: number,
  reach: number,
): Edge {
  if (edge.isBorder) return edge;
  const length = Math.max(1, to - from);
  const first = Math.max(0, Math.ceil(from + length * 0.04));
  const last = Math.min(width - 1, to - length * 0.04);
  let best = edge;
  let bestSum = -Infinity;
  for (let a = -reach; a <= reach; a += 1) {
    for (let b = -reach; b <= reach; b += 1) {
      const slope = edge.slope + (b - a) / length;
      const start = edge.start + edge.slope * from + a - slope * from;
      let sum = 0;
      for (let x = first; x <= last; x += 1) {
        const y = Math.floor(start + slope * x + 0.5);
        if (y >= 0 && y < height) sum += contrast[y * width + x]! * sign;
      }
      if (sum > bestSum) [best, bestSum] = [{ start, slope }, sum];
    }
  }
  return best;
}

/**
 * Tells whether there is plain paper along the inside of all sides. From afar,
 * a few lines of text look like a dark card, but there are gaps between letters.
 */
function hasSolidSides(grey: Grey, { width, height }: Size, sides: Sides, sign: number): boolean {
  const corners = cornersOf(sides);
  const [top, bottom, left, right] = sides;
  const order = [top, right, bottom, left];
  const reach = Math.max(3, Math.max(width, height) * 0.006);
  const at = (x: number, y: number): number | undefined =>
    x < 0 || y < 0 || x >= width || y >= height
      ? undefined
      : grey[Math.floor(y) * width + Math.floor(x)];
  return corners.every((from, side) => {
    if (order[side]!.isBorder) return true;
    const to = corners[(side + 1) % 4]!;
    const length = distance(from, to);
    // Points to the inside, because the corners are listed clockwise.
    const [nx, ny] = [(-(to.y - from.y) / length) * reach, ((to.x - from.x) / length) * reach];
    let solid = 0;
    let total = 0;
    for (let i = Math.ceil(length * 0.06); i <= length * 0.94; i += 1) {
      const x = from.x + ((to.x - from.x) * i) / length;
      const y = from.y + ((to.y - from.y) * i) / length;
      const inside = at(x + nx, y + ny);
      const outside = at(x - nx, y - ny);
      if (inside === undefined || outside === undefined) continue;
      total += 1;
      if ((inside - outside) * sign >= MIN_SOLID_CONTRAST) solid += 1;
    }
    return solid >= total * MIN_SOLID;
  });
}

/**
 * Cropping must not lose text, not even a page number. Letters alternate
 * between light and dark within a few pixels, unlike the edges of objects.
 */
function hasTextOutside(grey: Grey, { width, height }: Size, corners: Corners): boolean {
  const margin = Math.max(width, height) * 0.012;
  const changes = new Uint32Array(256);
  const outside = new Uint8Array(width * height);
  let insideCount = 0;
  // How much the distance from each side grows along both axes.
  const sides = corners.map((corner, i) => {
    const next = corners[(i + 1) % 4]!;
    const length = distance(corner, next);
    return { corner, dx: (next.x - corner.x) / length, dy: (next.y - corner.y) / length };
  });
  const starts = new Float64Array(4);
  for (let y = 0; y < height; y += 1) {
    for (const [side, { corner, dx, dy }] of sides.entries()) {
      starts[side] = dx * (y - corner.y) + dy * corner.x;
    }
    for (let x = 1; x < width - 1; x += 1) {
      const i = y * width + x;
      let depth = Infinity;
      for (let side = 0; side < 4; side += 1) {
        const inside = starts[side]! - sides[side]!.dy * x;
        if (inside < depth) depth = inside;
      }
      if (depth >= margin) {
        changes[Math.abs(grey[i + 1]! - grey[i - 1]!)]! += 1;
        insideCount += 1;
      } else if (depth < -margin) outside[i] = 1;
    }
  }
  // Letters are among the strongest changes on the page.
  let strongest = 255;
  for (let seen = 0; strongest > 0; strongest -= 1) {
    seen += changes[strongest]!;
    if (seen > insideCount * 0.01) break;
  }
  const limit = Math.max(MIN_LETTER_CONTRAST, strongest * 0.3);

  let rows = 0;
  for (let y = 0; y < height; y += 1) {
    /** Where the brightness changed its direction last. */
    let turns: number[] = [];
    let previous = 0;
    let isText = false;
    for (let x = 1; x < width - 1 && !isText; x += 1) {
      const i = y * width + x;
      if (outside[i] === 0) {
        turns = [];
        previous = 0;
        continue;
      }
      const change = grey[i + 1]! - grey[i - 1]!;
      if (Math.abs(change) < limit || Math.sign(change) === previous) continue;
      previous = Math.sign(change);
      turns = [...turns.filter((turn) => x - turn < LETTERS_WIDTH), x];
      isText = turns.length >= LETTERS_TURNS;
    }
    if (isText) rows += 1;
    if (rows >= LETTERS_ROWS) return true;
  }
  return false;
}

/** The contrast along both axes. Columns are stored as rows of a turned image. */
interface Contrast {
  size: Size;
  turned: Size;
  rows: Float32Array;
  columns: Float32Array;
}

function measureContrast(grey: ArrayLike<number>, size: Size, limit: number): Contrast {
  const turned = { width: size.height, height: size.width };
  return {
    size,
    turned,
    rows: verticalContrast(grey, size, limit),
    columns: verticalContrast(transpose(grey, size), turned, limit),
  };
}

/** The sides of a page in the order top, bottom, left, right. */
type Sides = readonly [Edge, Edge, Edge, Edge];

function cornersOf([top, bottom, left, right]: Sides): Corners {
  return [meet(top, left), meet(top, right), meet(bottom, right), meet(bottom, left)];
}

/** Finds the exact place of all sides, once it is roughly known. */
function adjustSides(contrast: Contrast, sides: Sides, sign: number, reach: number): Sides {
  const { size, turned, rows, columns } = contrast;
  const [a, b, c, d] = cornersOf(sides);
  const [top, bottom, left, right] = sides;
  return [
    adjust(rows, size, top, [a.x, b.x], sign, reach),
    adjust(rows, size, bottom, [d.x, c.x], -sign, reach),
    adjust(columns, turned, left, [a.y, d.y], sign, reach),
    adjust(columns, turned, right, [b.y, c.y], -sign, reach),
  ];
}

/** Four lines that may be the sides of a page, which is lighter (1) or darker (-1). */
interface Candidate {
  sides: Sides;
  sign: number;
  score: number;
  /** The sides are already at the right place, apart from the last few pixels. */
  isExact?: boolean;
}

/**
 * Rates how well four lines match the sides of a page, or returns 0. Areas that
 * cannot get more than `record` are not looked at.
 */
function rateSides(
  { size, rows }: Contrast,
  columns: Float32Array,
  sides: Sides,
  sign: number,
  record = 0,
): number {
  const corners = cornersOf(sides);
  const area = areaOf(corners) / (size.width * size.height);
  if (area < MIN_AREA || area > MAX_AREA || Math.sqrt(area) <= record) return 0;
  if (!isPlausible(corners, size)) return 0;
  const [a, b, c, d] = corners;
  const [top, bottom, left, right] = sides;
  const coverages = [
    ...(top.isBorder ? [] : [measureSide(rows, size, [a, b], sign, false)]),
    ...(bottom.isBorder ? [] : [measureSide(rows, size, [d, c], -sign, false)]),
    ...(left.isBorder ? [] : [measureSide(columns, size, [a, d], sign, true)]),
    ...(right.isBorder ? [] : [measureSide(columns, size, [b, c], -sign, true)]),
  ];
  // A page may leave the image on one side.
  if (coverages.length < 3 || Math.min(...coverages) < MIN_COVERAGE) return 0;
  const coverage = coverages.reduce((sum, side) => sum + side, 0) / coverages.length;
  if (coverage < MIN_TOTAL_COVERAGE) return 0;
  return coverage ** 2 * Math.sqrt(area) * (coverages.length === 4 ? 1 : 0.8);
}

/** Finds the brightness that separates two kinds of pixels best (Otsu's method). */
function findThreshold(grey: ArrayLike<number>): number {
  const counts = new Uint32Array(256);
  let total = 0;
  for (const level of Array.from(grey)) {
    const value = Math.min(255, Math.round(level));
    counts[value]! += 1;
    total += value;
  }
  let best = 0;
  let bestSpread = 0;
  let below = 0;
  let sum = 0;
  for (let value = 0; value < 255; value += 1) {
    below += counts[value]!;
    sum += counts[value]! * value;
    const above = grey.length - below;
    if (below === 0 || above === 0) continue;
    const spread = below * above * (sum / below - (total - sum) / above) ** 2;
    if (spread > bestSpread) [best, bestSpread] = [value, spread];
  }
  return best + 0.5;
}

/** Returns the largest connected area of light pixels (`sign` 1) or dark ones (-1). */
function findLargestArea(grey: ArrayLike<number>, { width, height }: Size, sign: number): number[] {
  const threshold = findThreshold(grey);
  const open = Uint8Array.from(grey, (value) => ((value - threshold) * sign > 0 ? 1 : 0));
  let largest: number[] = [];
  for (const [first, isOpen] of open.entries()) {
    if (isOpen === 0) continue;
    const area = [first];
    open[first] = 0;
    for (const i of area) {
      const x = i % width;
      const neighbours = [
        x > 0 ? i - 1 : -1,
        x < width - 1 ? i + 1 : -1,
        i - width,
        i + width < width * height ? i + width : -1,
      ];
      for (const next of neighbours) {
        if (next < 0 || open[next] === 0) continue;
        open[next] = 0;
        area.push(next);
      }
    }
    if (area.length > largest.length) largest = area;
  }
  return largest;
}

/** Puts a line through the outermost points of an area. Corners may be round. */
function fitEdge(points: ReadonlyMap<number, number>): Edge | undefined {
  const sorted = [...points].sort(([a], [b]) => a - b);
  const inner = sorted.slice(Math.ceil(sorted.length * 0.15), Math.floor(sorted.length * 0.85));
  const half = Math.floor(inner.length / 2);
  if (half < 4) return undefined;
  const middleOf = (values: number[]): number =>
    values.sort((a, b) => a - b)[Math.floor(values.length / 2)]!;
  // Medians ignore the few places at which something else touches the card.
  const slope = middleOf(
    inner.slice(0, half).map(([x, y], i) => {
      const [nextX, nextY] = inner[i + half]!;
      return (nextY - y) / (nextX - x);
    }),
  );
  return { start: middleOf(inner.map(([x, y]) => y - slope * x)), slope };
}

/**
 * Finds the sides of the largest plain area. This works for small cards, whose
 * sides are shorter than the lines of a patterned table.
 */
function findAreaSides(grey: ArrayLike<number>, size: Size, sign: number): Sides | undefined {
  const top = new Map<number, number>();
  const bottom = new Map<number, number>();
  const left = new Map<number, number>();
  const right = new Map<number, number>();
  for (const i of findLargestArea(grey, size, sign)) {
    const x = i % size.width;
    const y = Math.floor(i / size.width);
    top.set(x, Math.min(top.get(x) ?? Infinity, y));
    bottom.set(x, Math.max(bottom.get(x) ?? 0, y + 1));
    left.set(y, Math.min(left.get(y) ?? Infinity, x));
    right.set(y, Math.max(right.get(y) ?? 0, x + 1));
  }
  const [a, b, c, d] = [fitEdge(top), fitEdge(bottom), fitEdge(left), fitEdge(right)];
  return a && b && c && d ? [a, b, c, d] : undefined;
}

/**
 * Finds a card or a sheet of paper in a photo. Returns nothing if the photo
 * shows no page, or if there is text around it.
 */
export function findPage(grey: Grey, size: Size): Corners | undefined {
  const scale = SEARCH_SIZE / Math.max(size.width, size.height);
  if (scale > 1) return undefined;
  const small = {
    width: Math.round(size.width * scale),
    height: Math.round(size.height * scale),
  };
  if (Math.min(small.width, small.height) < SEARCH_SIZE / 8) return undefined;

  const copy = shrink(grey, size, small);
  const contrast = measureContrast(copy, small, MAX_CONTRAST);
  const upright = transpose(contrast.columns, contrast.turned);
  const rows = findEdges(contrast.rows, small);
  const columns = findEdges(contrast.columns, contrast.turned);
  const start: Edge = { start: 0, slope: 0, isBorder: true };
  const bottomEnd: Edge = { ...start, start: small.height };
  const rightEnd: Edge = { ...start, start: small.width };

  const candidates: Candidate[] = [];
  // The page may be lighter or darker than its surroundings.
  for (const sign of [1, -1]) {
    let best: Candidate | undefined;
    const [tops, bottoms] = sign === 1 ? [rows.up, rows.down] : [rows.down, rows.up];
    const [lefts, rights] = sign === 1 ? [columns.up, columns.down] : [columns.down, columns.up];
    for (const top of [...tops, start]) {
      for (const bottom of [...bottoms, bottomEnd]) {
        for (const left of [...lefts, start]) {
          for (const right of [...rights, rightEnd]) {
            const sides: Sides = [top, bottom, left, right];
            const record = best?.score ?? 0;
            const score = rateSides(contrast, upright, sides, sign, record);
            if (score > record) best = { sides, sign, score };
          }
        }
      }
    }
    const area = findAreaSides(copy, small, sign);
    const score = area ? rateSides(contrast, upright, area, sign) : 0;
    // Lines of a pattern only look like a page if they are long. A plain area with
    // four clear sides is a page, no matter how small it is.
    if (area && score > 0) {
      const share = areaOf(cornersOf(area)) / (small.width * small.height);
      const clarity = score / Math.sqrt(share);
      const rating = clarity > CLEAR_AREA ? clarity : score;
      candidates.push({ sides: area, sign, score: rating, isExact: true });
    }
    if (best) candidates.push(best);
  }
  if (candidates.length === 0) return undefined;

  // The last step uses the larger image.
  const fine = measureContrast(grey, size, MAX_FINE_CONTRAST);
  const check = ({ sides: rough, sign, isExact }: Candidate): Corners | undefined => {
    let sides = rough;
    for (const reach of isExact ? [1] : [6, 3]) {
      sides = adjustSides(contrast, sides, sign, reach);
    }
    sides = sides.map((edge) => ({ ...edge, start: edge.start / scale })) as unknown as Sides;
    for (const reach of [6, 3]) sides = adjustSides(fine, sides, sign, reach);
    const corners = cornersOf(sides);
    const isPage =
      isPlausible(corners, size) &&
      hasSolidSides(grey, size, sides, sign) &&
      !hasTextOutside(grey, size, corners);
    return isPage ? corners : undefined;
  };
  candidates.sort((a, b) => b.score - a.score);
  for (const candidate of candidates) {
    const corners = check(candidate);
    if (corners) return corners;
  }
  return undefined;
}

/** Maps points from 0 to 1 on the flat page to the photo. */
interface Projection {
  /** Factors of `u`, factors of `v`, and what is added to them. */
  x: readonly [number, number, number];
  y: readonly [number, number, number];
  depth: readonly [number, number];
}

function createProjection([a, b, c, d]: Corners): Projection {
  const [x1, y1, x2, y2] = [b.x - c.x, b.y - c.y, d.x - c.x, d.y - c.y];
  const [x3, y3] = [a.x - b.x + c.x - d.x, a.y - b.y + c.y - d.y];
  const scale = x1 * y2 - x2 * y1;
  const g = (x3 * y2 - x2 * y3) / scale;
  const h = (x1 * y3 - x3 * y1) / scale;
  return {
    x: [b.x - a.x + g * b.x, d.x - a.x + h * d.x, a.x],
    y: [b.y - a.y + g * b.y, d.y - a.y + h * d.y, a.y],
    depth: [g, h],
  };
}

/** A page as it would look from straight above. */
export interface FlatPage {
  grey: Uint8ClampedArray;
  size: Size;
  /** Maps points of the flat page to the original image. */
  toOriginal: (point: Vertex) => Vertex;
}

/**
 * Finds a page in a photo and draws it as seen from straight above.
 *
 * @param photo The original image, in the size `photoSize`.
 * @param sample A small copy in which the page is searched.
 */
export function cutOutPage(
  original: Size,
  photo: Grey,
  photoSize: Size,
  sample: Grey,
  sampleSize: Size,
  targetSize = DEFAULT_TARGET_SIZE,
): FlatPage | undefined {
  const found = findPage(sample, sampleSize);
  if (!found) return undefined;
  const factor = photoSize.width / sampleSize.width;
  const corners = found.map(({ x, y }) => ({ x: x * factor, y: y * factor })) as unknown as Corners;
  const [a, b, c, d] = corners;
  const width = Math.max(distance(a, b), distance(d, c));
  const height = Math.max(distance(a, d), distance(b, c));

  // Small pages in large photos are enlarged as if they were an image themselves.
  const enlarged = photoSize.width / original.width;
  const longest = Math.max(width, height);
  const wanted = Math.min(targetSize, (longest / enlarged) * MAX_ENLARGEMENT);
  const zoom = Math.max(1, wanted / longest);
  const size = { width: Math.round(width * zoom), height: Math.round(height * zoom) };

  const projection = createProjection(corners);
  return {
    grey: draw(photo, photoSize, size, projection),
    size,
    toOriginal: (point) => {
      const u = INSET + (point.x / size.width) * INNER;
      const v = INSET + (point.y / size.height) * INNER;
      const { x, y, depth } = projection;
      const scale = (depth[0] * u + depth[1] * v + 1) * enlarged;
      return { x: (x[0] * u + x[1] * v + x[2]) / scale, y: (y[0] * u + y[1] * v + y[2]) / scale };
    },
  };
}

/**
 * Mixes four pixels of the photo for each pixel of the flat page. This runs for
 * millions of pixels, so it creates no objects.
 */
function draw(
  photo: Grey,
  { width, height }: Size,
  size: Size,
  { x: [xu, xv, x0], y: [yu, yv, y0], depth: [g, h] }: Projection,
): Uint8ClampedArray {
  const result = new Uint8ClampedArray(size.width * size.height);
  const maxX = width - 1.001;
  const maxY = height - 1.001;
  let target = 0;
  for (let y = 0; y < size.height; y += 1) {
    const v = INSET + ((y + 0.5) / size.height) * INNER;
    const rowX = xv * v + x0;
    const rowY = yv * v + y0;
    const rowDepth = h * v + 1;
    for (let x = 0; x < size.width; x += 1) {
      const u = INSET + ((x + 0.5) / size.width) * INNER;
      const scale = 1 / (g * u + rowDepth);
      let px = (xu * u + rowX) * scale - 0.5;
      let py = (yu * u + rowY) * scale - 0.5;
      px = px < 0 ? 0 : px > maxX ? maxX : px;
      py = py < 0 ? 0 : py > maxY ? maxY : py;
      const column = Math.floor(px);
      const row = Math.floor(py);
      const right = px - column;
      const below = py - row;
      const i = row * width + column;
      const above = photo[i]! * (1 - right) + photo[i + 1]! * right;
      const under = photo[i + width]! * (1 - right) + photo[i + width + 1]! * right;
      result[target] = above * (1 - below) + under * below;
      target += 1;
    }
  }
  return result;
}
