import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import sharp from 'sharp';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { findMissedAreas, findMissedLines, isEmpty } from '../src/engine/coverage';
import {
  addLatin,
  areasOf,
  dropNonsense,
  findDoubtfulLines,
  findDoubtfulParts,
  findMissedParts,
  improvePart,
  insertLine,
  mergeLines,
  readMissedPart,
  replaceParts,
  type Reading,
} from '../src/engine/reading';
import { groupByScript, type ScriptGroup } from '../src/engine/scripts';
import { findTableLayout } from '../src/engine/table';
import { createOcrClient, TesseractEngine, type EngineResult, type OcrClient } from '../src/index';
import { toModelName } from '../src/languages';
import { box, blankImage, bytesOf, drawText, fakeEngine, LINES } from './support/fixtures';

// The images are stored, because most computers lack fonts for these scripts.
const fixture = (name: string, type = 'png') =>
  readFile(fileURLToPath(new URL(`./fixtures/${name}.${type}`, import.meta.url)));

const TEXTS = {
  hindi: ['hi', 'दुकान का समय सुबह दस बजे से शाम सात बजे तक\nकृपया अपना बिल संभालकर रखें'],
  korean: ['ko', '우리 가게는 매일 아침 열 시에 문을 엽니다\n영수증을 보관해 주세요'],
  thai: ['th', 'ร้านเปิดเวลาสิบโมงเช้าทุกวัน\nกรุณาเก็บใบเสร็จไว้'],
  chinese: ['zh-Hans', '本店每天早上十点开始营业\n请保留好您的收据'],
  arabic: ['ar', 'يفتح المتجر أبوابه في الساعة العاشرة صباحا\nيرجى الاحتفاظ بالفاتورة'],
} as const;
const names = Object.keys(TEXTS) as (keyof typeof TEXTS)[];

/** Share of characters at the right place. One similar letter may be confused. */
function similarity(actual = '', expected = ''): number {
  const [found, wanted] = [Array.from(actual), Array.from(expected)];
  const same = wanted.filter((char, index) => char === found[index]);
  return same.length / Math.max(found.length, wanted.length);
}

describe('reading other scripts', () => {
  let cachePath: string;
  let client: OcrClient;

  beforeAll(async () => {
    cachePath = await mkdtemp(join(tmpdir(), 'ocr-scanner-test-'));
    client = createOcrClient({
      languages: ['en', ...names.map((name) => TEXTS[name][0])],
      engine: new TesseractEngine({ allowDownload: false, cachePath }),
    });
  });
  afterAll(async () => {
    await client.close();
    await rm(cachePath, { recursive: true, force: true });
  });

  it.each(names)('reads %s', async (name) => {
    const [language, text] = TEXTS[name];
    const response = await client.documentTextDetection(await fixture(name), {
      languageHints: [language],
    });
    expect(similarity(response.fullTextAnnotation?.text, text)).toBeGreaterThan(0.94);
  });

  it('finds out which of the enabled languages is used', async () => {
    const response = await client.documentTextDetection(await fixture('korean'));
    expect(similarity(response.fullTextAnnotation?.text, TEXTS.korean[1])).toBeGreaterThan(0.94);
    expect(response.textAnnotations[0]!.locale).toBe('ko');
  }, 60_000);

  describe('without any configuration', () => {
    let automatic: OcrClient;
    beforeAll(() => {
      // Only the installed models can be used, and the others are skipped.
      automatic = createOcrClient({
        engine: new TesseractEngine({ allowDownload: false, cachePath }),
      });
    });
    afterAll(() => automatic.close());

    it('reads a sideways page', async () => {
      const lines = ['Invoice number 48213', 'The quick brown fox jumps over it', 'Thank you'];
      const text = lines
        .map((line, i) => `<text x="60" y="${80 + i * 88}">${line}</text>`)
        .join('');
      const page = sharp(
        Buffer.from(
          '<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="460" font-size="40" ' +
            `font-family="sans-serif"><rect width="100%" height="100%" fill="#fff"/>${text}</svg>`,
        ),
      );
      const response = await automatic.documentTextDetection(await bytesOf(page.rotate(90).png()));
      expect(response.fullTextAnnotation?.text).toBe(lines.join('\n'));
    });

    it.each(names)('detects %s', async (name) => {
      const [language, text] = TEXTS[name];
      const response = await automatic.documentTextDetection(await fixture(name));
      expect(similarity(response.fullTextAnnotation?.text, text)).toBeGreaterThan(0.94);
      expect(response.textAnnotations[0]!.locale).toBe(language);
    });

    it('reads names, numbers and Hindi on one card', async () => {
      const response = await automatic.documentTextDetection(await fixture('hindi-card'));
      expect(response.fullTextAnnotation?.text).toContain('राहुल शर्मा');
      expect(response.fullTextAnnotation?.text).toContain('Name: Rahul Sharma');
      expect(response.fullTextAnnotation?.text).toContain('15/08/1990');
    });

    it('is not misled by the edges of a photographed card', async () => {
      const photo = await fixture('hindi-card-photo', 'jpg');
      const response = await automatic.documentTextDetection(photo);
      expect(response.fullTextAnnotation?.text).toBe(
        [
          'नाम: राहुल शर्मा',
          'Name: Rahul Sharma',
          'जन्म तिथि / DOB: 15/08/1990',
          'पुरुष / MALE',
          'पता: मकान नं. 42, गांधी नगर, जयपुर 302015',
        ].join('\n'),
      );
    });

    it('straightens a card that was photographed at an angle', async () => {
      const photo = await fixture('hindi-card-angle', 'jpg');
      const { fullTextAnnotation, textAnnotations } = await automatic.documentTextDetection(photo);
      expect(fullTextAnnotation?.text).toContain('नाम: राहुल शर्मा\nName: Rahul Sharma');
      expect(fullTextAnnotation?.text).toContain('15/08/1990');
      // The boxes belong to the original photo, in which the card is distorted.
      const name = textAnnotations.find(({ description }) => description.startsWith('Name'))!;
      const bottomLeft = name.boundingPoly.vertices[3]!;
      expect(Math.hypot(bottomLeft.x - 260, bottomLeft.y - 300)).toBeLessThan(5);
    });

    it('does not take a photographed sign for an empty page', async () => {
      const photo = await fixture('hindi-sign-photo', 'jpg');
      const response = await automatic.documentTextDetection(photo);
      expect(response.fullTextAnnotation?.text).toBe('सावधान\nआगे रास्ता बंद है');
    });

    it('reads every row of a bill without borders', async () => {
      const bill = await fixture('hindi-bill');
      const rows = [
        'श्री गणेश किराना भंडार, मुख्य बाजार',
        'बिल संख्या 48213 दिनांक 5 अप्रैल 2026',
        'क्रम विवरण मात्रा राशि',
        '1 चावल 5 250.00',
        '2 चीनी 2 90.00',
        '3 सरसों तेल 1 140.00',
        '4 दाल 3 330.00',
        'कुल योग 810.00',
        'धन्यवाद, कृपया फिर पधारें',
      ];
      const page = await automatic.documentTextDetection(bill);
      expect(page.fullTextAnnotation?.text).toBe(rows.join('\n'));
      const scattered = await automatic.textDetection(bill);
      expect(scattered.textAnnotations[0]?.description).toBe(rows.join('\n'));
    });

    it('turns an upside-down English page instead of guessing a script', async () => {
      const image = await bytesOf(drawText().rotate(180).png());
      const response = await automatic.documentTextDetection(image);
      expect(response.fullTextAnnotation?.text).toBe(LINES.join('\n'));
    });
  });

  it('reads English words even if only Hindi is enabled', async () => {
    const response = await client.documentTextDetection(await fixture('hindi-card'), {
      languageHints: ['hi'],
    });
    expect(response.fullTextAnnotation?.text).toContain('Name: Rahul Sharma');
  });

  it('reads large letters of a second script in a small picture', async () => {
    // Enlarging the picture makes the letters too large for the models.
    const response = await client.documentTextDetection(await fixture('korean-large'), {
      languageHints: ['en', 'ko'],
    });
    expect(response.fullTextAnnotation?.text).toBe('환영합니다\nMy file 2026');
  });

  it('reads several scripts on one page', async () => {
    const response = await client.documentTextDetection(await fixture('mixed'), {
      languageHints: ['en', 'hi', 'ko', 'ar'],
    });
    const lines = response.fullTextAnnotation?.text.split('\n') ?? [];
    const firstLine = (name: keyof typeof TEXTS) => TEXTS[name][1].split('\n')[0];
    expect(lines).toHaveLength(4);
    expect(lines[0]).toBe('Welcome to our little shop');
    expect(similarity(lines[1], firstLine('hindi'))).toBeGreaterThan(0.94);
    expect(similarity(lines[2], firstLine('korean'))).toBeGreaterThan(0.94);
    expect(similarity(lines[3], firstLine('arabic'))).toBeGreaterThan(0.94);
  }, 60_000);
});

describe('language codes', () => {
  it.each([
    ['en', 'eng'],
    ['en-US', 'eng'],
    ['zh', 'chi_sim'],
    ['zh-CN', 'chi_sim'],
    ['zh-Hant-TW', 'chi_tra'],
    ['zh_HK', 'chi_tra'],
    ['hy', 'hye'],
    ['mn', 'mon'],
    ['nb', 'nor'],
    ['tl', 'fil'],
    ['sr', 'srp'],
    ['uz-Cyrl-UZ', 'uzb_cyrl'],
    ['uz', 'uzb'],
    ['chi_tra', 'chi_tra'],
    ['myfont', 'myfont'],
  ])('maps %s to %s', (code, model) => {
    expect(toModelName(code)).toBe(model);
  });

  it.each(['', 'xx', '../eng', 'eng+fra'])('refuses %j', (code) => {
    expect(() => toModelName(code)).toThrow('Unsupported language code.');
  });
});

describe('groups of scripts', () => {
  const modelsOf = (...models: string[]) => groupByScript(models).map((group) => group.models);

  it('reads languages with the same script together', () => {
    expect(modelsOf('eng', 'deu', 'rus', 'ukr')).toEqual([
      ['eng', 'deu'],
      ['rus', 'ukr'],
    ]);
  });

  it('keeps simplified and traditional Chinese apart', () => {
    expect(modelsOf('chi_sim', 'chi_tra')).toEqual([['chi_sim'], ['chi_tra']]);
  });
});

describe('spaces', () => {
  async function textOf(...words: [text: string, left: number, right: number, space?: boolean][]) {
    const line = {
      words: words.map(([text, left, right, spaceAfter]) => ({
        text,
        confidence: 1,
        box: box(left, 0, right, 20),
        ...(spaceAfter !== undefined && { spaceAfter }),
      })),
    };
    const result: EngineResult = { blocks: [{ paragraphs: [{ lines: [line] }] }] };
    const client = createOcrClient({ engine: fakeEngine(async () => result) });
    const response = await client.documentTextDetection(await bytesOf(blankImage(400, 50).png()));
    expect(response.lineAnnotations[0]?.text).toBe(response.fullTextAnnotation?.text);
    return response.fullTextAnnotation?.text;
  }

  it('joins the pieces of Chinese and Japanese text', async () => {
    expect(await textOf(['自由', 0, 40], ['，', 45, 50], ['在', 60, 80])).toBe('自由，在');
    expect(await textOf(['良心', 0, 40], [',', 42, 46], ['並', 60, 80])).toBe('良心,並');
  });

  it('keeps wide gaps and spaces next to other scripts', async () => {
    expect(await textOf(['姓名', 0, 40], ['地址', 140, 180])).toBe('姓名 地址');
    expect(await textOf(['金额', 0, 40], ['4250', 50, 90], ['元', 100, 120])).toBe('金额 4250 元');
  });

  it('follows the engine for scripts such as Thai and Korean', async () => {
    expect(await textOf(['เปิด', 0, 40, false], ['เวลา', 42, 80])).toBe('เปิดเวลา');
    expect(await textOf(['인', 0, 20, false], ['간은', 25, 60, true], ['모든', 70, 99])).toBe(
      '인간은 모든',
    );
  });
});

describe('nonsense', () => {
  const line = (text: string, confidence: number) => ({
    words: [{ text, confidence, box: box(0, 0, 100, 20) }],
  });
  const read = (model: string) => {
    const lines = [line('a clear line', 0.95), line('shadow', 0.1)];
    const result = { blocks: [{ paragraphs: [{ lines }] }] };
    const [{ profile }] = groupByScript([model]) as [ScriptGroup];
    const { blocks } = dropNonsense({
      ...{ result, profile, confidence: 0.6, score: 1 },
      ...{ letters: 16, fragments: 0, lineHeight: 20 },
    });
    return blocks[0]!.paragraphs[0]!.lines.length;
  };

  it('removes made-up lines from clear pages', () => {
    expect(read('eng')).toBe(1);
  });

  it('keeps them for models that underrate themselves', () => {
    expect(read('khm')).toBe(2);
  });
});

describe('the digit 1 in Hindi text', () => {
  const word = (text: string, left: number, width: number, confidence = 0.95) => ({
    ...{ text, confidence },
    box: box(left, 0, left + width, 20),
  });
  const toReading = (model: string, words: ReturnType<typeof word>[]) => {
    const [{ profile }] = groupByScript([model]) as [ScriptGroup];
    return {
      ...{ result: { blocks: [{ paragraphs: [{ lines: [{ words }] }] }] }, profile },
      ...{ confidence: 0.9, score: 1, letters: 10, fragments: 0, lineHeight: 20 },
    };
  };
  const combine = (sign: string, latin: string) => {
    const hindi = toReading('hin', [word(sign, 10, 2), word('चावल', 30, 60)]);
    const english = toReading('eng', [word(latin, 8, 7, 0.6), word('ATT', 30, 60, 0.2)]);
    const [line] = addLatin(hindi, english).result.blocks[0]!.paragraphs[0]!.lines;
    return line!.words.map(({ text }) => text).join(' ');
  };

  it('is restored if the English model sees it', () => {
    expect(combine('।', '1')).toBe('1 चावल');
    expect(combine('4।', '11')).toBe('11 चावल');
  });

  it('does not replace full stops and lines of tables', () => {
    expect(combine('।', '|')).toBe('। चावल');
    expect(combine('।', '12')).toBe('। चावल');
  });
});

describe('numbers in a Hindi table', () => {
  const word = (text: string, left: number, right: number, confidence = 0.95) => ({
    ...{ text, confidence },
    box: box(left, 0, right, 20),
  });
  const toReading = (model: string, words: ReturnType<typeof word>[], isTable: boolean) => {
    const [{ profile }] = groupByScript([model]) as [ScriptGroup];
    return {
      ...{ result: { blocks: [{ paragraphs: [{ lines: [{ words }] }] }] }, profile, isTable },
      ...{ confidence: 0.9, score: 1, letters: 10, fragments: 0, lineHeight: 20 },
    };
  };
  const combine = (
    hindi: ReturnType<typeof word>[],
    latin: ReturnType<typeof word>[],
    isTable = true,
  ) => {
    const { result } = addLatin(toReading('hin', hindi, isTable), toReading('eng', latin, isTable));
    return result.blocks[0]!.paragraphs[0]!.lines[0]!.words.map(({ text }) => text).join(' ');
  };
  const rice = word('चावल', 30, 90);
  const amount = word('250.00', 300, 360);

  it('are put together if they were read in pieces', () => {
    const pieces = [rice, word('250', 300, 330), word('.', 332, 336), word('09', 340, 360)];
    expect(combine(pieces, [amount])).toBe('चावल 250.00');
  });

  it('are added where the Hindi model sees nothing', () => {
    const latin = [word('1', 5, 12), word('ATT', 30, 90, 0.2), word('5', 200, 210), amount];
    expect(combine([rice, amount], latin)).toBe('1 चावल 5 250.00');
    expect(combine([rice, amount], latin, false)).toBe('चावल 250.00');
  });

  it('are not added if the English model is unsure', () => {
    expect(combine([rice, amount], [word('5', 200, 210, 0.6), amount])).toBe('चावल 250.00');
  });
});

describe('table layout', () => {
  type Part = [left: number, right: number];
  /** Draws lines of text, 10 pixels high, that consist of the given parts. */
  const draw = (lines: Part[][], grid = false) => {
    const [width, height] = [400, 200];
    const grey = new Uint8Array(width * height).fill(255);
    lines.forEach((parts, index) => {
      for (const [left, right] of parts) {
        for (let y = 10 + index * 20; y < 20 + index * 20; y += 1) {
          for (let x = left; x < right; x += 2) grey[y * width + x] = 0;
        }
      }
    });
    for (let y = 0; grid && y < height; y += 1) grey[y * width + 200] = 0;
    return findTableLayout({ grey, width, height });
  };
  const row: Part[] = [
    [10, 100],
    [300, 350],
  ];
  const columns: Part[] = [
    [10, 180],
    [210, 380],
  ];

  it('finds rows with short cells, also between other lines', () => {
    expect(draw([row, row, row])).toBe('rows');
    expect(draw([[[10, 380]], row, row, [[10, 300]]])).toBe('rows');
  });

  it('tells a grid from rows without borders', () => {
    expect(draw([row, row, row], true)).toBe('grid');
  });

  it('keeps text in columns and plain pages apart', () => {
    expect(draw([columns, columns, columns, columns, columns, row, row])).toBeUndefined();
    expect(draw([[[10, 380]], [[10, 380]], row])).toBeUndefined();
    expect(draw([])).toBeUndefined();
  });
});

describe('missed lines', () => {
  /** Draws dotted bars, which look like lines of text. */
  function preview(...bars: [top: number, bottom: number][]) {
    const grey = new Uint8Array(100 * 100).fill(255);
    for (const [top, bottom] of bars) {
      for (let y = top; y < bottom; y += 1) {
        for (let x = 10; x < 90; x += 2) grey[y * 100 + x] = 0;
      }
    }
    return { grey, width: 100, height: 100 };
  }
  const first = { x0: 20, x1: 180, y0: 20, y1: 40 };

  it('reports lines that were not read, in pixels of the image', () => {
    expect(findMissedLines(preview([10, 20], [40, 50]), 200, [first], 20)).toEqual([20]);
    expect(findMissedLines(preview([10, 20], [40, 50]), 200, [], 0)).toEqual([20, 20]);
  });

  it('finds where the skipped text is', () => {
    const page = preview([10, 20], [40, 50]);
    // The end of the first line was cut off, and the second one was skipped.
    const cut = { ...first, x1: 160 };
    expect(findMissedAreas(page, 200, [cut], 20)).toEqual([
      { x0: 20, y0: 80, x1: 178, y1: 100 },
      { x0: 160, y0: 20, x1: 178, y1: 40 },
    ]);
    expect(findMissedAreas(preview([30, 95]), 200, [], 20)).toEqual([]);
    expect(findMissedAreas(page, 200, [], 0)).toEqual([]);
  });

  it('takes only pages without any ink for empty', () => {
    expect(isEmpty(preview())).toBe(true);
    expect(isEmpty(preview([10, 95]))).toBe(false);
  });

  it('ignores pictures, rules and pages that were read completely', () => {
    expect(findMissedLines(preview([10, 20], [30, 95]), 200, [first], 20)).toEqual([]);
    expect(findMissedLines(preview([10, 20], [40, 42]), 200, [first], 20)).toEqual([]);
    expect(findMissedLines(preview([10, 20]), 200, [first], 20)).toEqual([]);
  });
});

describe('a closer look', () => {
  type Item = [text: string, left: number, right: number, confidence?: number];
  const line = (top: number, ...items: Item[]) => ({
    words: items.map(([text, left, right, confidence = 0.95]) => ({
      ...{ text, confidence },
      box: box(left, top, right, top + 20),
    })),
  });
  const toReading = (model: string, ...lines: ReturnType<typeof line>[]): Reading => {
    const [{ profile }] = groupByScript([model]) as [ScriptGroup];
    return {
      ...{ result: { blocks: [{ paragraphs: [{ lines }] }] }, profile },
      ...{ confidence: 0.9, score: 1, letters: 10, fragments: 0, lineHeight: 20 },
    };
  };
  const textOf = ({ result }: Reading) =>
    result.blocks.flatMap(({ paragraphs }) =>
      paragraphs.flatMap(({ lines }) =>
        lines.map(({ words }) => words.map(({ text }) => text).join(' ')),
      ),
    );

  it('replaces only the words that make no sense', () => {
    const page = toReading('eng', line(0, ['fafdy', 0, 60, 0.2], ['DOB:', 70, 110]));
    const [part] = findDoubtfulParts(page);
    expect(part!.line.words).toHaveLength(1);
    const better = improvePart(part!, toReading('hin', line(0, ['तिथि', 0, 60])));
    expect(textOf(replaceParts(page, new Map([[part!.line, better!.line]])))).toEqual([
      'तिथि DOB:',
    ]);
    expect(improvePart(part!, toReading('hin', line(0, ['तिथि', 0, 60, 0.3])))).toBeUndefined();
    // Digits alone do not show that the script is right.
    expect(improvePart(part!, toReading('hin', line(0, ['1234', 0, 60])))).toBeUndefined();
  });

  it('does not guess the script from small print on the side', () => {
    const side = {
      words: [{ text: 'issuedon', confidence: 0.1, box: box(0, 0, 20, 300) }],
    };
    const level = line(40, ['fafdy', 100, 160, 0.1], ['Government', 170, 300]);
    expect(findDoubtfulLines(toReading('eng', side, level), true)?.box?.x0).toBe(100);
    // Pages in vertical lines exist as well.
    expect(findDoubtfulLines(toReading('eng', side), true)?.box?.x0).toBe(0);
  });

  it('completes a word that was cut off', () => {
    const page = toReading('eng', line(0, ['Ramesh', 0, 80], ['Kuma', 90, 140]));
    const [part] = findMissedParts(page, [{ x0: 141, y0: 4, x1: 150, y1: 18 }]);
    const closer = (text: string) =>
      readMissedPart(part!, toReading('eng', line(0, ['Ramesh', 0, 80], [text, 90, 150])));
    expect(closer('Kumar')!.words.map(({ text }) => text)).toEqual(['Ramesh', 'Kumar']);
    expect(closer('Kamar')).toBeUndefined();
    expect(closer('Kuma|')).toBeUndefined();
  });

  it('adds a skipped line at its place', () => {
    const page = toReading('eng', line(0, ['Above', 0, 80]), line(80, ['Below', 0, 80]));
    const [part] = findMissedParts(page, [{ x0: 0, y0: 40, x1: 90, y1: 60 }]);
    const found = readMissedPart(part!, toReading('hin', line(40, ['शर्मा', 0, 90])));
    expect(textOf(insertLine(page, found!))).toEqual(['Above', 'शर्मा', 'Below']);
    expect(textOf(insertLine(page, line(40, ['Aside', 300, 380])))).toEqual([
      ...['Above', 'Below', 'Aside'],
    ]);
    expect(textOf(insertLine(page, line(-40, ['Title', 0, 80])))[0]).toBe('Title');
    const unsure = toReading('hin', line(40, ['शर्मा', 0, 90, 0.6]));
    expect(readMissedPart(part!, unsure)).toBeUndefined();
  });

  it('replaces scraps that were read in the place of a line', () => {
    const scrap = line(40, ['L|', 30, 40, 0.6]);
    const page = toReading('eng', line(0, ['Above', 0, 80]), scrap, line(80, ['Below', 0, 80]));
    expect(areasOf(page)).toHaveLength(2);
    const [part] = findMissedParts(page, [{ x0: 0, y0: 40, x1: 90, y1: 60 }]);
    const found = readMissedPart(part!, toReading('hin', line(40, ['शर्मा', 0, 90])));
    expect(textOf(insertLine(page, found!))).toEqual(['Above', 'शर्मा', 'Below']);
  });

  it('improves each card if a line runs across two of them', () => {
    const page = toReading('eng', line(0, ['qzx', 0, 60, 0.3], ['Account', 300, 380]));
    const hindi = toReading('hin', line(0, ['शर्मा', 0, 60], ['झठट', 300, 380, 0.2]));
    expect(textOf(mergeLines(page, [hindi]))).toEqual(['शर्मा Account']);
  });
});
