import type { ImagePreview } from './types';

export interface Area {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** Brightness below which a pixel of the cleaned preview belongs to a letter. */
export const INK = 170;
/** Even a single small letter has more dark pixels than this. */
const SPECKS = 12;

/** Tells whether there is anything on the page that could be text. */
export function isEmpty({ grey }: ImagePreview): boolean {
  let ink = 0;
  for (const value of grey) if (value < INK) ink += 1;
  return ink <= SPECKS;
}

/** Marks the pixels of the preview that belong to recognised lines. */
function cover(
  { width, height }: ImagePreview,
  found: readonly Area[],
  scale: number,
  margin: number,
): Uint8Array {
  const covered = new Uint8Array(width * height);
  for (const area of found) {
    const left = Math.max(0, Math.floor(area.x0 * scale) - margin);
    const right = Math.min(width, Math.ceil(area.x1 * scale) + margin);
    const bottom = Math.min(height, Math.ceil(area.y1 * scale) + margin);
    for (let y = Math.max(0, Math.floor(area.y0 * scale) - margin); y < bottom; y += 1) {
      if (right > left) covered.fill(1, y * width + left, y * width + right);
    }
  }
  return covered;
}

/**
 * Finds lines of text that a recognition has skipped, and returns their
 * heights in pixels of the image, from small to large.
 *
 * Tesseract sometimes drops a whole line and still reports a high confidence
 * for the rest, so only the image itself can reveal it. Pictures and borders
 * do not count, because they are not as tall as a line.
 *
 * @param found Areas of the recognised lines, in pixels of the image.
 * @param lineHeight Typical height of the recognised lines, or 0 without any.
 */
export function findMissedLines(
  preview: ImagePreview,
  imageWidth: number,
  found: readonly Area[],
  lineHeight: number,
): number[] {
  const { grey, width, height } = preview;
  const scale = width / imageWidth;
  const covered = cover(preview, found, scale, 1);

  const usual = lineHeight * scale;
  const [lowest, highest] = usual > 0 ? [usual * 0.4, usual * 2] : [4, height / 2];
  const heights: number[] = [];
  let start = -1;
  let ink = 0;
  for (let y = 0; y <= height; y += 1) {
    let count = 0;
    for (let i = y * width; y < height && i < (y + 1) * width; i += 1) {
      if (grey[i]! < INK && covered[i] === 0) count += 1;
    }
    if (count > 1) {
      if (start < 0) start = y;
      ink += count;
      continue;
    }
    const band = y - start;
    // A line of several letters has more ink than a square of its height.
    if (start >= 0 && band >= lowest && band <= highest && ink > band * band * 0.8) {
      heights.push(band / scale);
    }
    start = -1;
    ink = 0;
  }
  return heights.sort((a, b) => a - b);
}

/** Gaps between words are narrower than this many line heights. */
const WORD_GAP = 0.7;

/**
 * Finds the places of short pieces of text that a recognition has skipped: a
 * line next to a picture, or the last letter of a line.
 *
 * @returns Areas in pixels of the image, the widest ones first.
 */
export function findMissedAreas(
  preview: ImagePreview,
  imageWidth: number,
  found: readonly Area[],
  lineHeight: number,
): Area[] {
  const { grey, width, height } = preview;
  const scale = width / imageWidth;
  const usual = lineHeight * scale;
  if (usual < 4) return [];
  const covered = cover(preview, found, scale, 0);
  const reach = Math.round(usual * WORD_GAP);

  // Joins the letters of each row, so that connected pixels are a line of text.
  const open = new Uint8Array(width * height);
  for (let y = 0; y < height; y += 1) {
    let last = -Infinity;
    for (let x = 0; x < width; x += 1) {
      const i = y * width + x;
      if (covered[i] === 1) last = -Infinity;
      else if (grey[i]! < INK) {
        if (x - last <= reach) open.fill(1, y * width + last, i);
        open[i] = 1;
        last = x;
      }
    }
  }

  const areas: Area[] = [];
  for (const [first, isOpen] of open.entries()) {
    if (isOpen === 0) continue;
    open[first] = 0;
    const queue = [first];
    const area = { x0: width, y0: height, x1: 0, y1: 0 };
    for (const i of queue) {
      const x = i % width;
      const y = Math.floor(i / width);
      area.x0 = Math.min(area.x0, x);
      area.x1 = Math.max(area.x1, x + 1);
      area.y0 = Math.min(area.y0, y);
      area.y1 = Math.max(area.y1, y + 1);
      for (let dy = -1; dy <= 1; dy += 1) {
        for (let dx = -1; dx <= 1; dx += 1) {
          const next = i + dy * width + dx;
          const isInside = x + dx >= 0 && x + dx < width && y + dy >= 0 && y + dy < height;
          if (!isInside || open[next] === 0) continue;
          open[next] = 0;
          queue.push(next);
        }
      }
    }
    const tall = area.y1 - area.y0;
    // The boxes of tilted lines are much higher than their letters.
    if (tall < usual * 0.25 || tall > usual * 1.8) continue;
    areas.push({
      x0: area.x0 / scale,
      y0: area.y0 / scale,
      x1: area.x1 / scale,
      y1: area.y1 / scale,
    });
  }
  return areas.sort((a, b) => b.x1 - b.x0 - (a.x1 - a.x0));
}
