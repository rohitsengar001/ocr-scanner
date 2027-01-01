import type { Vertex } from '../types';

export interface Size {
  width: number;
  height: number;
}

export interface PreprocessorOptions {
  /**
   * Images whose longer side is below this many pixels are enlarged, because
   * small letters are the most common cause of errors. Default: 2000.
   */
  targetSize?: number;
  /**
   * Cuts a card or a sheet of paper out of a photo, and shows it as if it was
   * photographed from straight above. Has no effect if there is text around it.
   * Default: true.
   */
  crop?: boolean;
  /** Straightens images that are tilted by up to 15 degrees. Default: true. */
  deskew?: boolean;
}

/** Working size for skew detection. Larger images do not improve the result. */
const ANALYSIS_SIZE = 800;
export const DEFAULT_TARGET_SIZE = 2000;
export const MAX_ENLARGEMENT = 3;
const MAX_ANGLE = 15;
const COARSE_STEP = 1;
const FINE_STEP = 0.1;
const RADIANS = Math.PI / 180;

/** Works out the size at which an image should be recognised. */
export function chooseSize({ width, height }: Size, targetSize = DEFAULT_TARGET_SIZE): Size {
  const factor = Math.min(MAX_ENLARGEMENT, Math.max(1, targetSize / Math.max(width, height)));
  return { width: Math.round(width * factor), height: Math.round(height * factor) };
}

/** Size of the small copy that `estimateSkew` works on. */
export function chooseAnalysisSize({ width, height }: Size): Size {
  const factor = Math.min(1, ANALYSIS_SIZE / Math.max(width, height));
  return {
    width: Math.max(1, Math.round(width * factor)),
    height: Math.max(1, Math.round(height * factor)),
  };
}

/** Size of the grid that captures lighting but no letters. */
export function chooseLightingSize({ width, height }: Size): Size {
  return { width: Math.ceil(width / 64), height: Math.ceil(height / 64) };
}

/** Collects the coordinates of strong vertical brightness changes. */
function findEdges(grey: ArrayLike<number>, { width, height }: Size): Int16Array {
  const edges: number[] = [];
  let total = 0;
  const difference = (x: number, y: number): number =>
    Math.abs(grey[y * width + x]! - grey[(y - 1) * width + x]!);
  for (let y = 1; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) total += difference(x, y);
  }
  const threshold = Math.max(8, (total / (width * Math.max(1, height - 1))) * 3);
  for (let y = 1; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if (difference(x, y) > threshold) edges.push(x, y);
    }
  }
  return Int16Array.from(edges);
}

/**
 * Returns the tilt of the text in degrees, clockwise.
 *
 * When edges are projected along the direction of the text, they pile up at
 * the top and bottom of each line. The angle with the sharpest peaks wins.
 */
export function estimateSkew(grey: ArrayLike<number>, size: Size): number {
  const edges = findEdges(grey, size);
  if (edges.length < 200) return 0;

  const reach = size.width + size.height;
  const rows = new Uint32Array(reach * 2);
  const sharpness = (degrees: number): number => {
    const sin = Math.sin(degrees * RADIANS);
    const cos = Math.cos(degrees * RADIANS);
    rows.fill(0);
    for (let i = 0; i < edges.length; i += 2) {
      rows[Math.round(edges[i + 1]! * cos - edges[i]! * sin) + reach]! += 1;
    }
    let sum = 0;
    for (const count of rows) sum += count * count;
    return sum;
  };
  const search = (from: number, to: number, step: number): number => {
    let best = 0;
    let bestScore = -1;
    const steps = Math.round((to - from) / step);
    for (let i = 0; i <= steps; i += 1) {
      const angle = from + i * step;
      const score = sharpness(angle);
      if (score > bestScore) [best, bestScore] = [angle, score];
    }
    return best;
  };

  const coarse = search(-MAX_ANGLE, MAX_ANGLE, COARSE_STEP);
  const fine = search(coarse - COARSE_STEP, coarse + COARSE_STEP, FINE_STEP);
  // Require a clear win, so that images without text lines stay untouched.
  return Math.abs(fine) >= 0.5 && sharpness(fine) > sharpness(0) * 1.1 ? fine : 0;
}

/**
 * Maps points of an image that was enlarged and then rotated clockwise around
 * its centre by `degrees` back to the original image.
 */
export function createReverseMapper(
  original: Size,
  enlarged: Size,
  rotated: Size,
  degrees: number,
): (point: Vertex) => Vertex {
  const cos = Math.cos(degrees * RADIANS);
  const sin = Math.sin(degrees * RADIANS);
  return (point) => {
    const x = point.x - rotated.width / 2;
    const y = point.y - rotated.height / 2;
    return {
      x: ((x * cos + y * sin + enlarged.width / 2) * original.width) / enlarged.width,
      y: ((y * cos - x * sin + enlarged.height / 2) * original.height) / enlarged.height,
    };
  };
}
