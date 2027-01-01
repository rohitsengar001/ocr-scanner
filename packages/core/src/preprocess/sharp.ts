import type { ImagePreprocessor, UprightImage } from '../engine/types';
import { OcrError } from '../errors';
import { removeCodes } from './codes';
import {
  chooseAnalysisSize,
  chooseLightingSize,
  chooseSize,
  createReverseMapper,
  estimateSkew,
  type PreprocessorOptions,
  type Size,
} from './geometry';
import { removeGrid } from './grid';
import { cutOutPage } from './page';
import { chooseBackground, dodge, hasLightText, stretchLightness } from './pixels';

export type SharpPreprocessorOptions = PreprocessorOptions;

async function loadSharp() {
  try {
    return (await import(/* webpackIgnore: true */ 'sharp')).default;
  } catch (cause) {
    throw new OcrError(
      'UNAVAILABLE',
      'Image clean-up needs the "sharp" package. Run: npm install sharp',
      { cause },
    );
  }
}

/**
 * Cleans up images in Node.js: applies the EXIF orientation, enlarges small
 * images, evens out shadows, straightens tilted text and stretches the
 * contrast. Requires the `sharp` package.
 */
export function createSharpPreprocessor(options: SharpPreprocessorOptions = {}): ImagePreprocessor {
  const { targetSize, crop = true, deskew = true } = options;
  return async (image, signal) => {
    const sharp = await loadSharp();
    const photoSize = chooseSize(image, targetSize);
    const photoSampleSize = chooseAnalysisSize(photoSize);

    const decode = async (): Promise<Uint8Array> => {
      const input = sharp(image.bytes, {
        limitInputPixels: image.width * image.height,
        // Many phones write harmless flaws that only count as warnings.
        failOn: 'error',
      }).autoOrient();
      const { hasAlpha } = await input.metadata();
      const background = hasAlpha
        ? chooseBackground(
            await input
              .clone()
              .resize({ ...photoSampleSize, fit: 'fill' })
              .toColourspace('srgb')
              .raw({ depth: 'uchar' })
              .toBuffer(),
          )
        : '#ffffff';
      return input
        .flatten({ background })
        .resize({ ...photoSize, fit: 'fill', kernel: 'cubic' })
        .grayscale()
        .raw()
        .toBuffer();
    };
    const photo = await decode().catch((cause: unknown) => {
      throw new OcrError('INVALID_ARGUMENT', 'Image is damaged or incomplete.', { cause });
    });
    signal.throwIfAborted();
    const open = (grey: Uint8Array | Uint8ClampedArray, from: Size) =>
      sharp(grey, { raw: { ...from, channels: 1 } });
    const shrink = (grey: Uint8Array | Uint8ClampedArray, from: Size, to: Size) =>
      open(grey, from)
        .resize({ ...to, fit: 'fill' })
        .extractChannel(0)
        .raw()
        .toBuffer();
    const photoSample = await shrink(photo, photoSize, photoSampleSize);
    const flat = crop
      ? cutOutPage(image, photo, photoSize, photoSample, photoSampleSize, targetSize)
      : undefined;
    signal.throwIfAborted();

    const page = flat?.grey ?? photo;
    const size = flat?.size ?? photoSize;
    const analysisSize = chooseAnalysisSize(size);
    const sample = flat ? await shrink(page, size, analysisSize) : photoSample;
    const isDark = hasLightText(sample, analysisSize);
    const tilt = deskew ? estimateSkew(sample, analysisSize) : 0;

    // Dividing by the lighting removes shadows and leaves only the letters.
    const upright = isDark ? page.map((value) => 255 - value) : page;
    const lightingSize = chooseLightingSize(size);
    const lighting = await open(upright, size)
      .resize({ ...lightingSize, fit: 'fill' })
      .negate()
      .extractChannel(0)
      .raw()
      .toBuffer();
    const overlay = await open(lighting, lightingSize)
      .resize({ ...size, fit: 'fill', kernel: 'cubic' })
      .extractChannel(0)
      .raw()
      .toBuffer();
    signal.throwIfAborted();
    const even = dodge(upright, overlay);

    const { data: clean, info } =
      tilt === 0
        ? { data: even, info: size }
        : await open(even, size)
            .rotate(-tilt, { background: '#ffffff' })
            .extractChannel(0)
            .raw()
            .toBuffer({ resolveWithObject: true });
    signal.throwIfAborted();
    const cleanSize = { width: info.width, height: info.height };
    stretchLightness(clean);
    removeCodes(clean, cleanSize);
    removeGrid(clean, cleanSize);
    const encode = async (image: ReturnType<typeof open>): Promise<UprightImage> => {
      const { data, info: result } = await image
        // One channel instead of three. Tesseract reads such files much faster.
        .toColourspace('b-w')
        // Without a density Tesseract guesses the resolution and logs a warning.
        .withDensity(300)
        .png({ compressionLevel: 1 })
        .toBuffer({ resolveWithObject: true });
      return { bytes: data, width: result.width, height: result.height };
    };
    const previewSize = chooseAnalysisSize(cleanSize);
    const [encoded, grey] = await Promise.all([
      encode(open(clean, cleanSize)),
      shrink(clean, cleanSize, previewSize),
    ]);
    const resize = (factor: number): Promise<UprightImage> => {
      const width = Math.max(1, Math.round(info.width * factor));
      return encode(open(clean, cleanSize).resize({ width, kernel: 'cubic' }));
    };
    const toFlat = createReverseMapper(size, size, info, -tilt);
    return {
      ...encoded,
      resize,
      preview: { grey, ...previewSize },
      toOriginal: flat
        ? (point) => flat.toOriginal(toFlat(point))
        : createReverseMapper(image, size, info, -tilt),
    };
  };
}
