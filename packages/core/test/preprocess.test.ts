import sharp from 'sharp';
import { describe, expect, it } from 'vitest';

import {
  chooseAnalysisSize,
  chooseSize,
  createReverseMapper,
  estimateSkew,
} from '../src/preprocess/geometry';
import { removeCodes } from '../src/preprocess/codes';
import { removeGrid } from '../src/preprocess/grid';
import { cutOutPage, findPage } from '../src/preprocess/page';
import {
  average,
  dodge,
  evenLighting,
  hasLightText,
  stretchContrast,
  stretchLightness,
  toGrey,
  writeGrey,
} from '../src/preprocess/pixels';
import { encodeGreyPng } from '../src/preprocess/png';
import { blankImage, drawText } from './support/fixtures';

async function measureSkew(degrees: number): Promise<number> {
  const rotated = await drawText().rotate(degrees, { background: '#fff' }).png().toBuffer();
  const { data, info } = await sharp(rotated)
    .grayscale()
    .raw()
    .toBuffer({ resolveWithObject: true });
  return estimateSkew(data, info);
}

describe('estimateSkew', () => {
  it.each([-12, -5, -1, 0, 2, 7, 14])('finds a tilt of %i degrees', async (degrees) => {
    expect(Math.abs((await measureSkew(degrees)) - degrees)).toBeLessThan(0.6);
  });

  it('leaves blank images alone', async () => {
    const data = await blankImage(200, 200).grayscale().raw().toBuffer();
    expect(estimateSkew(data, { width: 200, height: 200 })).toBe(0);
  });
});

describe('finding a page in a photo', () => {
  const size = { width: 800, height: 600 };
  const text = (x: number, y: number, words: string, color = '#111') =>
    `<text x="${x}" y="${y}" font-family="sans-serif" font-size="26" fill="${color}">${words}</text>`;
  const words = text(260, 260, 'Invoice number 48213') + text(260, 330, 'Thank you');
  const photo = (body: string, background = '#54483c') =>
    sharp(
      Buffer.from(
        `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="600">` +
          `<rect width="100%" height="100%" fill="${background}"/>${body}</svg>`,
      ),
    )
      .blur(0.8)
      .grayscale()
      .extractChannel(0)
      .raw()
      .toBuffer();
  const card = [
    [210, 170],
    [600, 130],
    [690, 460],
    [120, 430],
  ] as const;
  const shape = (color: string) => `<polygon points="${card.join(' ')}" fill="${color}"/>`;
  const expectCard = (found: ReturnType<typeof findPage>) => {
    expect(found).toHaveLength(4);
    for (const [i, [x, y]] of card.entries()) {
      expect(Math.hypot(found![i]!.x - x, found![i]!.y - y)).toBeLessThan(5);
    }
  };

  it('finds light and dark cards', async () => {
    expectCard(findPage(await photo(shape('#eee') + words), size));
    const dark = shape('#1d2f5c') + text(260, 300, 'Membership', '#fff');
    expectCard(findPage(await photo(dark, '#ccc'), size));
  });

  it('finds a small card on a striped table', async () => {
    const stripes = Array.from(
      { length: 30 },
      (_, i) => `<rect y="${i * 20}" width="800" height="9" fill="#7d6850"/>`,
    );
    const small = '<polygon points="260,210 570,222 560,412 255,400" fill="#eee"/>';
    const found = findPage(await photo(stripes.join('') + small + words), size)!;
    expect(Math.hypot(found[0].x - 260, found[0].y - 210)).toBeLessThan(5);
    expect(Math.hypot(found[2].x - 560, found[2].y - 412)).toBeLessThan(5);
  });

  it('finds a sheet that leaves the photo on one side', async () => {
    const sheet = '<polygon points="180,120 620,130 700,700 100,700" fill="#eee"/>';
    const found = findPage(await photo(sheet + words), size)!;
    expect(Math.abs(found[0].y - 120)).toBeLessThan(5);
    expect(found[2].y).toBeCloseTo(600);
  });

  it.each([
    ['a line above', text(200, 60, 'Read this first', '#fff')],
    ['a page number', text(380, 560, '12', '#fff')],
  ])('keeps the whole photo if there is %s', async (_, outside) => {
    expect(findPage(await photo(shape('#eee') + words + outside), size)).toBeUndefined();
  });

  it('does not take a block of text for a dark card', async () => {
    const { data, info } = await drawText()
      .extend({ right: 700, background: '#fff' })
      .resize({ width: 800 })
      .grayscale()
      .extractChannel(0)
      .raw()
      .toBuffer({ resolveWithObject: true });
    expect(findPage(data, info)).toBeUndefined();
  });

  it('leaves scans and empty images alone', async () => {
    expect(findPage(await photo(words, '#fff'), size)).toBeUndefined();
    expect(findPage(await photo('', '#fff'), size)).toBeUndefined();
    expect(findPage(new Uint8Array(100), { width: 10, height: 10 })).toBeUndefined();
  });

  it('maps the corners of the flat page back to the photo', async () => {
    const grey = await photo(shape('#eee') + words);
    const original = { width: 400, height: 300 };
    const flat = cutOutPage(original, grey, size, grey, size)!;
    const last = flat.toOriginal({ x: flat.size.width, y: flat.size.height });
    expect(Math.hypot(last.x - 345, last.y - 230)).toBeLessThan(6);
    // Enlarged at most three times, compared with the original.
    expect(flat.size.width).toBeLessThanOrEqual(3 * 290);
    expect(average(flat.grey)).toBeGreaterThan(200);
  });
});

describe('sizes', () => {
  it('enlarges small images only, and never too much', () => {
    expect(chooseSize({ width: 1000, height: 500 })).toEqual({ width: 2000, height: 1000 });
    expect(chooseSize({ width: 100, height: 50 })).toEqual({ width: 300, height: 150 });
    expect(chooseSize({ width: 4000, height: 3000 })).toEqual({ width: 4000, height: 3000 });
    expect(chooseAnalysisSize({ width: 1600, height: 2 })).toEqual({ width: 800, height: 1 });
  });

  it('maps points through enlarging and rotating', () => {
    // A 100x50 image, doubled and then turned clockwise by 90 degrees.
    const map = createReverseMapper(
      { width: 100, height: 50 },
      { width: 200, height: 100 },
      { width: 100, height: 200 },
      90,
    );
    const topLeft = map({ x: 100, y: 0 });
    expect(topLeft.x).toBeCloseTo(0);
    expect(topLeft.y).toBeCloseTo(0);
  });
});

describe('pixels', () => {
  it('converts to grey and back', () => {
    const rgba = Uint8ClampedArray.from([255, 255, 255, 0, 0, 0, 0, 0]);
    const grey = toGrey(rgba);
    expect([...grey]).toEqual([255, 0]);
    expect(average(grey)).toBe(127.5);
    writeGrey(rgba, grey);
    expect([...rgba]).toEqual([255, 255, 255, 255, 0, 0, 0, 255]);
  });

  it('tells light text from a dark photo', () => {
    const size = { width: 60, height: 60 };
    const draw = (page: number, ink: number) =>
      new Uint8Array(3600).fill(page).map((value, index) => (index % 12 === 0 ? ink : value));
    expect(hasLightText(draw(40, 200), size)).toBe(true);
    expect(hasLightText(draw(80, 10), size)).toBe(false);
    expect(hasLightText(draw(200, 255), size)).toBe(false);
  });

  it('removes shadows', () => {
    const page = Uint8ClampedArray.from([200, 100, 50]);
    evenLighting(page, Uint8ClampedArray.from([200, 100, 100]), false);
    expect([...page]).toEqual([255, 255, 128]);
  });

  it('stretches the contrast', () => {
    const grey = Uint8ClampedArray.from([100, 120, 200]);
    stretchContrast(grey);
    expect([...grey]).toEqual([0, 51, 255]);
    const flat = Uint8ClampedArray.from([80, 80]);
    stretchContrast(flat);
    expect([...flat]).toEqual([80, 80]);
  });

  // Small differences are enough to change what the engine reads.
  it('equal the results of sharp', async () => {
    const size = { width: 256, height: 256 };
    const open = (grey: Uint8Array) => sharp(grey, { raw: { ...size, channels: 1 } });
    const page = Uint8Array.from({ length: 256 * 256 }, (_, i) => i % 256);
    const overlay = Uint8Array.from(page, (_, i) => Math.floor(i / 256));
    const blended = await open(page)
      .composite([{ input: await open(overlay).png().toBuffer(), blend: 'colour-dodge' }])
      .extractChannel(0)
      .raw()
      .toBuffer();
    expect(Buffer.compare(dodge(page, overlay), blended)).toBe(0);

    for (const [low, high] of [
      [0, 255],
      [30, 90],
      [120, 250],
    ] as const) {
      const grey = Uint8Array.from(
        page,
        (value) => low + ((value * value) >> 8) * ((high - low) / 255),
      );
      const stretched = await open(grey).normalise().extractChannel(0).raw().toBuffer();
      stretchLightness(grey);
      expect(Buffer.compare(grey, stretched)).toBe(0);
    }
  });

  it('are written as a grey PNG', async () => {
    const size = { width: 31, height: 17 };
    const grey = Uint8Array.from({ length: 31 * 17 }, (_, i) => (i * 7) % 256);
    const image = sharp(await encodeGreyPng(grey, size));
    expect(await image.metadata()).toMatchObject({
      ...size,
      format: 'png',
      channels: 1,
      density: 300,
    });
    expect(Buffer.compare(await image.extractChannel(0).raw().toBuffer(), grey)).toBe(0);
  });
});

describe('grid lines', () => {
  const size = { width: 400, height: 300 };
  /** Draws a grid with one letter-like mark in it, and tells what is left of both. */
  const clean = (upright: number[], level: number[]) => {
    const grey = new Uint8Array(size.width * size.height).fill(255);
    const fill = (x0: number, y0: number, x1: number, y1: number) => {
      for (let y = y0; y < y1; y += 1) grey.fill(0, y * size.width + x0, y * size.width + x1);
    };
    for (const x of upright) {
      // A photographed line is not quite upright.
      fill(x, 20, x + 2, 150);
      fill(x + 1, 150, x + 3, 280);
    }
    for (const y of level) fill(20, y, 380, y + 2);
    fill(60, 60, 64, 80);
    removeGrid(grey, size);
    const inkOf = (x0: number, y0: number, x1: number, y1: number) => {
      let ink = 0;
      for (let y = y0; y < y1; y += 1) {
        for (let x = x0; x < x1; x += 1) if (grey[y * size.width + x] === 0) ink += 1;
      }
      return ink;
    };
    return { mark: inkOf(60, 60, 64, 80), total: inkOf(0, 0, size.width, size.height) };
  };

  it('are removed, and letters stay', () => {
    expect(clean([20, 200, 378], [20, 140, 278])).toEqual({ mark: 80, total: 80 });
  });

  it('stay if they are only a frame, a rule or an axis', () => {
    expect(clean([20, 378], [20, 278]).total).toBeGreaterThan(1000);
    expect(clean([], [100, 200, 250]).total).toBeGreaterThan(1000);
  });
});

describe('QR codes', () => {
  const size = { width: 800, height: 600 };
  /** Draws squares that are black or white in no particular order. */
  const drawCode = (grey: Uint8Array, left: number, top: number, count: number, side: number) => {
    let seed = 7;
    for (let i = 0; i < count * count; i += 1) {
      seed = (seed * 16_807) % 2_147_483_647;
      if (seed % 2 === 0) continue;
      const x = left + (i % count) * side;
      for (let row = 0; row < side; row += 1) {
        const start = (top + Math.floor(i / count) * side + row) * size.width + x;
        grey.fill(0, start, start + side);
      }
    }
  };

  it('are removed, because the engine would read letters into them', () => {
    const grey = new Uint8Array(size.width * size.height).fill(255);
    drawCode(grey, 500, 200, 33, 6);
    expect(grey.includes(0)).toBe(true);
    removeCodes(grey, size);
    expect(grey.includes(0)).toBe(false);
  });

  it('are told from text, icons and pictures', async () => {
    const { data, info } = await drawText({ size: 16 })
      .resize({ width: 800 })
      .grayscale()
      .extractChannel(0)
      .raw()
      .toBuffer({ resolveWithObject: true });
    const text = Uint8Array.from(data);
    removeCodes(text, info);
    expect(text).toEqual(Uint8Array.from(data));

    const icon = new Uint8Array(size.width * size.height).fill(255);
    drawCode(icon, 300, 300, 8, 6);
    for (let y = 50; y < 200; y += 1) icon.fill(0, y * size.width + 50, y * size.width + 200);
    const before = icon.slice();
    removeCodes(icon, size);
    expect(icon).toEqual(before);
  });
});
