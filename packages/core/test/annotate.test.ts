import { describe, expect, it } from 'vitest';

import { toAnnotateImageResponse } from '../src/annotate';
import type { EngineResult, EngineWord, Quad } from '../src/engine/types';

const page = { width: 400, height: 400 };

function word(text: string, left: number): EngineWord {
  const box: Quad = [
    { x: left, y: 100 },
    { x: left + 80, y: 100 },
    { x: left + 80, y: 120 },
    { x: left, y: 120 },
  ];
  return { text, confidence: 0.9, box };
}

const result: EngineResult = {
  blocks: [{ paragraphs: [{ lines: [{ words: [word('Total', 100), word('42', 200)] }] }] }],
};

/** Turns points around the middle of the page. */
const turnBy =
  (degrees: number) =>
  ({ x, y }: { x: number; y: number }) => {
    const angle = (degrees * Math.PI) / 180;
    const [dx, dy] = [x - 200, y - 200];
    return {
      x: Math.round(200 + dx * Math.cos(angle) - dy * Math.sin(angle)),
      y: Math.round(200 + dx * Math.sin(angle) + dy * Math.cos(angle)),
    };
  };

const corners: Quad = [
  { x: 100, y: 100 },
  { x: 280, y: 100 },
  { x: 280, y: 120 },
  { x: 100, y: 120 },
];

describe('boxes', () => {
  it.each([0, 7, -12, 90, 180])('follow text that is turned by %i degrees', (degrees) => {
    const turn = turnBy(degrees);
    const { lineAnnotations, fullTextAnnotation } = toAnnotateImageResponse(result, page, turn);
    const block = fullTextAnnotation!.pages[0]!.blocks[0]!;
    const boxes = [
      lineAnnotations[0]!.boundingPoly,
      block.boundingBox,
      block.paragraphs[0]!.boundingBox,
    ];
    for (const { vertices } of boxes) {
      vertices.forEach(({ x, y }, index) => {
        const expected = turn(corners[index]!);
        expect(Math.hypot(x - expected.x, y - expected.y)).toBeLessThan(2.5);
      });
    }
  });

  it('keep the box of the whole text upright', () => {
    const { textAnnotations } = toAnnotateImageResponse(result, page, turnBy(7));
    const [topLeft, topRight] = textAnnotations[0]!.boundingPoly.vertices;
    expect(topLeft!.y).toBe(topRight!.y);
  });

  it('stay inside the image', () => {
    const shift = ({ x, y }: { x: number; y: number }) => ({ x: x + 130, y: y + y / 100 + x / 9 });
    const { lineAnnotations } = toAnnotateImageResponse(result, page, shift);
    for (const { x, y } of lineAnnotations[0]!.boundingPoly.vertices) {
      expect(x).toBeLessThanOrEqual(page.width);
      expect(y).toBeLessThanOrEqual(page.height);
    }
  });
});
