// Measures the character error rate on generated images, with and without
// image clean-up. Run `npm run build` first, then `npm run benchmark`.
import sharp from 'sharp';

import { createOcrClient } from '../packages/core/dist/index.js';

const LINES = [
  'Invoice number 48213',
  'The quick brown fox jumps over the lazy dog',
  'Total amount due: $1,284.50 by 14 March 2026',
  'Please contact support before returning goods',
];
const TRUTH = LINES.join('\n');
const SHADOW =
  '<linearGradient id="shadow"><stop offset="0" stop-color="#fff"/>' +
  '<stop offset="1" stop-color="#444"/></linearGradient>';

function draw({ size = 40, color = '#000', background = '#fff' } = {}) {
  const text = LINES.map(
    (line, i) =>
      `<text x="${size * 1.5}" y="${size * (2 + i * 2.2)}" font-family="sans-serif" font-size="${size}" fill="${color}">${line}</text>`,
  ).join('');
  return sharp(
    Buffer.from(
      `<svg xmlns="http://www.w3.org/2000/svg" width="${size * 30}" height="${Math.round(size * 11.5)}">` +
        `${SHADOW}<rect width="100%" height="100%" fill="${background}"/>${text}</svg>`,
    ),
  );
}

const white = { background: '#fff' };
const IMAGES = {
  'clean scan': draw().png(),
  '14 px text': draw({ size: 14 }).png(),
  '10 px text': draw({ size: 10 }).png(),
  '8 px text': draw({ size: 8 }).png(),
  'low contrast': draw({ color: '#999', background: '#bbb' }).png(),
  'light on dark': draw({ color: '#fff', background: '#123' }).png(),
  'strong shadow': draw({ background: 'url(#shadow)' }).png(),
  'tilted by 3°': draw().rotate(3, white).png(),
  'tilted by 8°': draw().rotate(-8, white).png(),
  'heavy JPEG compression': draw({ size: 14 }).jpeg({ quality: 15 }),
  'out of focus': draw().blur(3).png(),
  sideways: draw().rotate(90).png(),
  'upside down': draw().rotate(180).png(),
  'white on transparent': draw({ color: '#fff', background: 'none' }).png(),
};

function editDistance(a, b) {
  let previous = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i += 1) {
    const current = [i];
    for (let j = 1; j <= b.length; j += 1) {
      const substitution = previous[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1);
      current[j] = Math.min(previous[j] + 1, current[j - 1] + 1, substitution);
    }
    previous = current;
  }
  return previous[b.length];
}

async function measure(options) {
  const client = createOcrClient(options);
  const rates = [];
  for (const image of Object.values(IMAGES)) {
    const { fullTextAnnotation } = await client.documentTextDetection(
      await image.clone().toBuffer(),
    );
    rates.push(editDistance(TRUTH, fullTextAnnotation?.text ?? '') / TRUTH.length);
  }
  await client.close();
  return rates;
}

const [plain, enhanced] = await Promise.all([measure({ preprocessor: false }), measure({})]);
const percent = (rate) => `${(rate * 100).toFixed(1)}%`;
const mean = (rates) => rates.reduce((sum, rate) => sum + rate, 0) / rates.length;
console.table(
  Object.fromEntries([
    ...Object.keys(IMAGES).map((name, i) => [
      name,
      { plain: percent(plain[i]), 'with clean-up': percent(enhanced[i]) },
    ]),
    ['average', { plain: percent(mean(plain)), 'with clean-up': percent(mean(enhanced)) }],
  ]),
);
