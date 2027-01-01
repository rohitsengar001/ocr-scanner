import type { EngineResult, EngineWord, Quad } from './engine/types';
import { hasSpaceBetween, heightOf } from './spacing';
import type {
  AnnotateImageResponse,
  Block,
  BoundingPoly,
  BreakType,
  LineAnnotation,
  Paragraph,
  Vertex,
  Word,
} from './types';

interface PageSize {
  width: number;
  height: number;
}

type PointMapper = (point: Vertex) => Vertex;

function mean(items: readonly { confidence: number }[]): number {
  return items.reduce((sum, item) => sum + item.confidence, 0) / items.length;
}

/** Smallest upright rectangle that contains all given polygons. */
function enclose(polygons: readonly BoundingPoly[]): BoundingPoly {
  let left = Infinity;
  let top = Infinity;
  let right = -Infinity;
  let bottom = -Infinity;
  for (const { vertices } of polygons) {
    for (const { x, y } of vertices) {
      left = Math.min(left, x);
      top = Math.min(top, y);
      right = Math.max(right, x);
      bottom = Math.max(bottom, y);
    }
  }
  return {
    vertices: [
      { x: left, y: top },
      { x: right, y: top },
      { x: right, y: bottom },
      { x: left, y: bottom },
    ],
  };
}

/** Unit vector along the text, from the upper and lower edges of its parts. */
function directionOf(polygons: readonly BoundingPoly[]): Vertex {
  let x = 0;
  let y = 0;
  for (const { vertices } of polygons) {
    const [topLeft, topRight, bottomRight, bottomLeft] = vertices as unknown as Quad;
    x += topRight.x - topLeft.x + bottomRight.x - bottomLeft.x;
    y += topRight.y - topLeft.y + bottomRight.y - bottomLeft.y;
  }
  const length = Math.hypot(x, y);
  return length === 0 ? { x: 1, y: 0 } : { x: x / length, y: y / length };
}

/** Smallest rectangle that contains all given polygons and follows their text. */
function encloseTilted(polygons: readonly BoundingPoly[], page: PageSize): BoundingPoly {
  const { x: cos, y: sin } = directionOf(polygons);
  const level = polygons.map(({ vertices }) => ({
    vertices: vertices.map(({ x, y }) => ({ x: x * cos + y * sin, y: y * cos - x * sin })),
  }));
  const limit = (value: number, max: number): number =>
    Math.min(Math.max(Math.round(value), 0), max);
  return {
    vertices: enclose(level).vertices.map(({ x, y }) => ({
      x: limit(x * cos - y * sin, page.width),
      y: limit(x * sin + y * cos, page.height),
    })),
  };
}

function toPoly(box: Quad, mapPoint: PointMapper): BoundingPoly {
  return { vertices: box.map(mapPoint) };
}

function toWord(word: EngineWord, breakType: BreakType | undefined, mapPoint: PointMapper): Word {
  const source = word.symbols?.length ? word.symbols : [word];
  const symbols = source.map((symbol, index) => ({
    text: symbol.text,
    confidence: symbol.confidence,
    boundingBox: toPoly(symbol.box, mapPoint),
    ...(breakType !== undefined &&
      index === source.length - 1 && { property: { detectedBreak: { type: breakType } } }),
  }));
  return { symbols, confidence: word.confidence, boundingBox: toPoly(word.box, mapPoint) };
}

/** Converts engine output into the public, Vision compatible response. */
export function toAnnotateImageResponse(
  result: EngineResult,
  page: PageSize,
  mapPoint: PointMapper,
  locale?: string,
): AnnotateImageResponse {
  const lineAnnotations: LineAnnotation[] = [];
  const wordAnnotations: AnnotateImageResponse['textAnnotations'] = [];
  const blocks: Block[] = [];

  for (const engineBlock of result.blocks) {
    const paragraphs: Paragraph[] = [];
    for (const engineParagraph of engineBlock.paragraphs) {
      const lines = engineParagraph.lines.filter((line) => line.words.length > 0);
      const words: Word[] = [];
      lines.forEach((line, lineIndex) => {
        const height = heightOf(line.words);
        const lineEnd = lineIndex === lines.length - 1 ? 'LINE_BREAK' : 'EOL_SURE_SPACE';
        const breaks = line.words.map((word, index): BreakType | undefined => {
          const next = line.words[index + 1];
          if (!next) return lineEnd;
          return hasSpaceBetween(word, next, height) ? 'SPACE' : undefined;
        });
        const lineWords = line.words.map((word, index) => toWord(word, breaks[index], mapPoint));
        line.words.forEach((word, index) => {
          wordAnnotations.push({
            description: word.text,
            boundingPoly: lineWords[index]!.boundingBox,
            score: word.confidence,
          });
        });
        lineAnnotations.push({
          text: line.words
            .map((word, index) => word.text + (breaks[index] === 'SPACE' ? ' ' : ''))
            .join(''),
          confidence: mean(line.words),
          boundingPoly: encloseTilted(
            lineWords.map((word) => word.boundingBox),
            page,
          ),
        });
        words.push(...lineWords);
      });
      if (words.length > 0) {
        paragraphs.push({
          words,
          confidence: mean(words),
          boundingBox: encloseTilted(
            words.map((word) => word.boundingBox),
            page,
          ),
        });
      }
    }
    if (paragraphs.length > 0) {
      blocks.push({
        blockType: 'TEXT',
        paragraphs,
        confidence: mean(paragraphs),
        boundingBox: encloseTilted(
          paragraphs.map((paragraph) => paragraph.boundingBox),
          page,
        ),
      });
    }
  }

  if (blocks.length === 0) {
    return { textAnnotations: [], fullTextAnnotation: null, lineAnnotations: [] };
  }

  const text = lineAnnotations.map((line) => line.text).join('\n');
  const confidence = mean(blocks);
  return {
    textAnnotations: [
      {
        description: text,
        boundingPoly: enclose(blocks.map((block) => block.boundingBox)),
        score: confidence,
        ...(locale !== undefined && { locale }),
      },
      ...wordAnnotations,
    ],
    fullTextAnnotation: { text, pages: [{ ...page, confidence, blocks }] },
    lineAnnotations,
  };
}
