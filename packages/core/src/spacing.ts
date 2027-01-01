import type { EngineWord } from './engine/types';
import type { Vertex } from './types';

/** Characters of scripts that never put a space between words. */
const CJK = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\u3000-\u303f\uff00-\uffef]/u;
/** Engines often confuse full-width punctuation with these. */
const PUNCTUATION = /[,.:;!?]/;
/** A gap this wide, relative to the height of the line, separates columns. */
const WIDE_GAP = 1.5;

function distance(a: Vertex, b: Vertex): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

/** Height of the tallest word of a line. */
export function heightOf(words: readonly EngineWord[]): number {
  return Math.max(0, ...words.map(({ box }) => distance(box[0], box[3])));
}

/** Distance from one word to the next in reading direction. Negative if they overlap. */
function gapBetween(left: EngineWord, right: EngineWord): number {
  const [start, end] = left.box;
  const length = Math.max(1, distance(start, end));
  const next = right.box[0];
  return ((next.x - end.x) * (end.x - start.x) + (next.y - end.y) * (end.y - start.y)) / length;
}

/** Tells whether there is a space between two neighbouring words. */
export function hasSpaceBetween(left: EngineWord, right: EngineWord, lineHeight: number): boolean {
  if (left.spaceAfter === false) return false;
  const before = left.text.trimEnd().slice(-1);
  const after = right.text.trimStart().slice(0, 1);
  const isInsideText =
    (CJK.test(before) && (CJK.test(after) || PUNCTUATION.test(after))) ||
    (PUNCTUATION.test(before) && CJK.test(after));
  return !isInsideText || gapBetween(left, right) > lineHeight * WIDE_GAP;
}
