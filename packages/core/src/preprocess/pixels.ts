/** Lighter pages on average never have light text. */
const DARK_PAGE = 110;
/** Letters stand out from an area of this share of the page. */
const SURROUNDINGS = 1 / 40;

/** Share of the darkest and lightest pixels ignored by the contrast stretch. */
const CLIP = 0.01;

/** Up to this share of visible pixels, they are taken for letters, not for a page. */
const MAX_INK = 0.4;
/** Average brightness above which letters need a dark background. */
const LIGHT_INK = 150;

/** Chooses the background that makes the letters of a transparent image readable. */
export function chooseBackground(rgba: Uint8Array | Uint8ClampedArray): '#ffffff' | '#000000' {
  let visible = 0;
  let brightness = 0;
  for (let p = 0; p < rgba.length; p += 4) {
    const alpha = rgba[p + 3]! / 255;
    visible += alpha;
    brightness += alpha * (0.299 * rgba[p]! + 0.587 * rgba[p + 1]! + 0.114 * rgba[p + 2]!);
  }
  const isInk = visible > 0 && visible < (rgba.length / 4) * MAX_INK;
  return isInk && brightness / visible > LIGHT_INK ? '#000000' : '#ffffff';
}

/** Converts RGBA pixels to one brightness value per pixel. */
export function toGrey(rgba: Uint8ClampedArray): Uint8ClampedArray {
  const grey = new Uint8ClampedArray(rgba.length / 4);
  for (let i = 0; i < grey.length; i += 1) {
    const p = i * 4;
    grey[i] = 0.299 * rgba[p]! + 0.587 * rgba[p + 1]! + 0.114 * rgba[p + 2]!;
  }
  return grey;
}

/** Average of all values. */
export function average(values: Uint8Array | Uint8ClampedArray): number {
  let sum = 0;
  for (const value of values) sum += value;
  return sum / values.length;
}

/**
 * Tells whether the page shows light text on a dark background. The brightness
 * alone does not, because photos may be too dark. Letters cover less area than
 * the background, so they are the pixels that differ most from their
 * surroundings.
 */
export function hasLightText(
  grey: Uint8Array | Uint8ClampedArray,
  { width, height }: { width: number; height: number },
): boolean {
  if (average(grey) >= DARK_PAGE) return false;
  const radius = Math.max(2, Math.round(Math.max(width, height) * SURROUNDINGS));
  // Sums of all pixels above and to the left give the average of any area.
  const stride = width + 1;
  const sums = new Float64Array(stride * (height + 1));
  for (let y = 0; y < height; y += 1) {
    let row = 0;
    for (let x = 0; x < width; x += 1) {
      row += grey[y * width + x]!;
      sums[(y + 1) * stride + x + 1] = sums[y * stride + x + 1]! + row;
    }
  }
  let balance = 0;
  for (let y = 0; y < height; y += 1) {
    const y0 = Math.max(0, y - radius);
    const y1 = Math.min(height, y + radius + 1);
    for (let x = 0; x < width; x += 1) {
      const x0 = Math.max(0, x - radius);
      const x1 = Math.min(width, x + radius + 1);
      const sum =
        sums[y1 * stride + x1]! -
        sums[y0 * stride + x1]! -
        sums[y1 * stride + x0]! +
        sums[y0 * stride + x0]!;
      balance += (grey[y * width + x]! - sum / ((x1 - x0) * (y1 - y0))) ** 3;
    }
  }
  return balance > 0;
}

/** Divides the page by its lighting, which removes shadows. Works in place. */
export function evenLighting(
  page: Uint8ClampedArray,
  lighting: Uint8ClampedArray,
  invert: boolean,
): void {
  for (let i = 0; i < page.length; i += 1) {
    const value = invert ? 255 - page[i]! : page[i]!;
    const light = invert ? 255 - lighting[i]! : lighting[i]!;
    page[i] = (value * 255) / Math.max(1, light);
  }
}

/**
 * The same for lighting that is already inverted, as `sharp` provides it. Equals
 * the blend mode "colour-dodge" of `sharp`, including the way it rounds.
 */
export function dodge(page: Uint8Array | Uint8ClampedArray, overlay: Uint8Array): Uint8Array {
  const shares = Float32Array.from({ length: 256 }, (_, level) => level / 255);
  const lights = shares.map((share) => 1 - share);
  const result = new Uint8Array(page.length);
  for (let i = 0; i < page.length; i += 1) {
    const share = shares[page[i]!]!;
    const light = lights[overlay[i]!]!;
    result[i] = share >= light ? 255 : Math.fround(Math.fround(share / light) * 255);
  }
  return result;
}

/** Maps the darkest and lightest pixels to black and white. Works in place. */
export function stretchContrast(grey: Uint8ClampedArray): void {
  const histogram = new Uint32Array(256);
  for (const value of grey) histogram[value]! += 1;

  const clipped = grey.length * CLIP;
  let low = 0;
  for (let count = histogram[0]!; count <= clipped && low < 255;) count += histogram[++low]!;
  let high = 255;
  for (let count = histogram[255]!; count <= clipped && high > 0;) count += histogram[--high]!;
  if (high <= low) return;

  const factor = 255 / (high - low);
  for (let i = 0; i < grey.length; i += 1) grey[i] = (grey[i]! - low) * factor;
}

/** Converts a grey level to lightness as the eye sees it (CIE L*), from 0 to 100. */
function toLightness(level: number): number {
  const value = level / 255;
  const light = value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  return light > 216 / 24389 ? 116 * Math.cbrt(light) - 16 : (light * 24389) / 27;
}

/** Grey levels by brightness, in the steps in which `sharp` looks them up. */
const LEVELS = Array.from({ length: 257 }, (_, step) => {
  const light = Math.min(1, step / 255);
  return Math.round(
    255 * (light <= 0.0031308 ? 12.92 * light : 1.055 * light ** (1 / 2.4) - 0.055),
  );
});

function fromLightness(lightness: number): number {
  const light = lightness > 8 ? ((lightness + 16) / 116) ** 3 : (lightness * 27) / 24389;
  const step = Math.floor(light * 255);
  const level = LEVELS[step]!;
  return level + (LEVELS[step + 1]! - level) * (light * 255 - step);
}

/**
 * Stretches the lightness like `normalise` of `sharp`, which converts the whole
 * image to another colour space and back. For grey images, a table of 256 levels
 * gives the same result many times faster. Works in place.
 */
export function stretchLightness(grey: Uint8Array): void {
  const histogram = new Uint32Array(256);
  for (const level of grey) histogram[level]! += 1;
  const counts = new Uint32Array(101);
  for (const [level, count] of histogram.entries()) {
    counts[Math.floor(toLightness(level) + 1e-9)]! += count;
  }
  const brightest = counts.findLastIndex((count) => count > 0);
  // `sharp` calculates with less precision here, which can move the limits.
  const scale = Math.fround(brightest / grey.length);
  const findLevel = (share: number): number => {
    let seen = 0;
    for (let lightness = 0; lightness <= brightest; lightness += 1) {
      seen += counts[lightness]!;
      if (Math.floor(Math.fround(seen * scale)) > share * (brightest + 1)) return lightness;
    }
    return brightest + 1;
  };
  const low = findLevel(CLIP);
  const high = findLevel(1 - CLIP);
  if (high - low <= 1) return;

  const levels = Uint8Array.from(histogram, (_, level) => {
    const stretched = ((toLightness(level) - low) * 100) / (high - low);
    return Math.round(fromLightness(Math.max(0, Math.min(100, stretched))));
  });
  for (let i = 0; i < grey.length; i += 1) grey[i] = levels[grey[i]!]!;
}

/** Writes brightness values back into RGBA pixels. */
export function writeGrey(rgba: Uint8ClampedArray, grey: Uint8ClampedArray): void {
  for (let i = 0; i < grey.length; i += 1) {
    const p = i * 4;
    rgba[p] = rgba[p + 1] = rgba[p + 2] = grey[i]!;
    rgba[p + 3] = 255;
  }
}
