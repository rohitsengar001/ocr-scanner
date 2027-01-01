import { withoutOrientation } from '../engine/orientation';
import type { EngineImage, ImagePreprocessor, UprightImage } from '../engine/types';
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
import { encodeGreyPng } from './png';
import {
  chooseBackground,
  evenLighting,
  hasLightText,
  stretchContrast,
  toGrey,
  writeGrey,
} from './pixels';

export type CanvasPreprocessorOptions = PreprocessorOptions;

function createCanvas(
  { width, height }: Size,
  background = '#ffffff',
): OffscreenCanvasRenderingContext2D {
  const context = new OffscreenCanvas(width, height).getContext('2d', {
    willReadFrequently: true,
  });
  if (!context) throw new OcrError('UNAVAILABLE', 'Canvas is not available.');
  context.fillStyle = background;
  context.fillRect(0, 0, width, height);
  context.imageSmoothingQuality = 'high';
  return context;
}

function resize(
  source: CanvasImageSource,
  size: Size,
  background?: string,
): OffscreenCanvasRenderingContext2D {
  const context = createCanvas(size, background);
  context.drawImage(source, 0, 0, size.width, size.height);
  return context;
}

function readGrey(context: OffscreenCanvasRenderingContext2D): Uint8ClampedArray {
  const { width, height } = context.canvas;
  return toGrey(context.getImageData(0, 0, width, height).data);
}

function drawGrey(grey: Uint8ClampedArray, size: Size): OffscreenCanvasRenderingContext2D {
  const context = createCanvas(size);
  const pixels = context.createImageData(size.width, size.height);
  writeGrey(pixels.data, grey);
  context.putImageData(pixels, 0, 0);
  return context;
}

function rotate(source: OffscreenCanvas, degrees: number): OffscreenCanvasRenderingContext2D {
  const radians = (degrees * Math.PI) / 180;
  const cos = Math.abs(Math.cos(radians));
  const sin = Math.abs(Math.sin(radians));
  const context = createCanvas({
    width: Math.ceil(source.width * cos + source.height * sin),
    height: Math.ceil(source.width * sin + source.height * cos),
  });
  context.translate(context.canvas.width / 2, context.canvas.height / 2);
  context.rotate(radians);
  context.drawImage(source, -source.width / 2, -source.height / 2);
  return context;
}

async function encode(
  context: OffscreenCanvasRenderingContext2D,
  grey = readGrey(context),
): Promise<UprightImage> {
  const { canvas } = context;
  const { width, height } = canvas;
  if (typeof CompressionStream === 'function') {
    return { bytes: await encodeGreyPng(grey, { width, height }), width, height };
  }
  const blob = await canvas.convertToBlob({ type: 'image/png' });
  return { bytes: new Uint8Array(await blob.arrayBuffer()), width, height };
}

function shrink(canvas: OffscreenCanvas, factor: number): OffscreenCanvasRenderingContext2D {
  return resize(canvas, {
    width: Math.max(1, Math.round(canvas.width * factor)),
    height: Math.max(1, Math.round(canvas.height * factor)),
  });
}

/** Decodes an image and turns it upright. */
async function decode({ bytes, width, height, orientation }: EngineImage): Promise<ImageBitmap> {
  // All browsers turn JPEG images, but not all of them turn PNG and WebP.
  const isTurnedByBrowser = orientation === 1 || bytes[0] === 0xff;
  const input = isTurnedByBrowser ? bytes : withoutOrientation(bytes);
  const bitmap = await createImageBitmap(new Blob([input as Uint8Array<ArrayBuffer>]), {
    imageOrientation: 'from-image',
  }).catch((cause: unknown) => {
    throw new OcrError('INVALID_ARGUMENT', 'Image is damaged or incomplete.', { cause });
  });
  if (isTurnedByBrowser) return bitmap;

  const context = createCanvas({ width, height }, 'transparent');
  // One matrix for each EXIF orientation from 2 to 8.
  const matrix = (
    [
      [-1, 0, 0, 1, width, 0],
      [-1, 0, 0, -1, width, height],
      [1, 0, 0, -1, 0, height],
      [0, 1, 1, 0, 0, 0],
      [0, 1, -1, 0, width, 0],
      [0, -1, -1, 0, width, height],
      [0, -1, 1, 0, 0, height],
    ] as const
  )[orientation - 2];
  if (matrix) context.setTransform(new DOMMatrix([...matrix]));
  context.drawImage(bitmap, 0, 0);
  bitmap.close();
  return context.canvas.transferToImageBitmap();
}

/** The browser counterpart of the `sharp` preprocessor. */
export function createCanvasPreprocessor(
  options: CanvasPreprocessorOptions = {},
): ImagePreprocessor {
  const { targetSize, crop = true, deskew = true } = options;
  return async (image, signal) => {
    const photoSize = chooseSize(image, targetSize);
    const bitmap = await decode(image);
    const photoSampleSize = chooseAnalysisSize(photoSize);
    const { data: preview } = resize(bitmap, photoSampleSize, 'transparent').getImageData(
      0,
      0,
      photoSampleSize.width,
      photoSampleSize.height,
    );
    const photo = resize(bitmap, photoSize, chooseBackground(preview));
    bitmap.close();
    signal.throwIfAborted();

    const photoSample = readGrey(resize(photo.canvas, photoSampleSize));
    const flat = crop
      ? cutOutPage(image, readGrey(photo), photoSize, photoSample, photoSampleSize, targetSize)
      : undefined;
    signal.throwIfAborted();

    const page = flat ? drawGrey(flat.grey, flat.size) : photo;
    const size = flat?.size ?? photoSize;
    const analysisSize = chooseAnalysisSize(size);
    const sample = flat ? readGrey(resize(page.canvas, analysisSize)) : photoSample;
    const tilt = deskew ? estimateSkew(sample, analysisSize) : 0;

    // Shrinking keeps only the lighting. Smoothing on the way back up avoids
    // visible edges between the cells of the grid.
    const lighting = resize(resize(page.canvas, chooseLightingSize(size)).canvas, size);
    const grey = readGrey(page);
    evenLighting(grey, readGrey(lighting), hasLightText(sample, analysisSize));
    stretchContrast(grey);
    const clean = drawGrey(grey, size);

    const straight = tilt === 0 ? clean : rotate(clean.canvas, -tilt);
    const cells = readGrey(straight);
    removeCodes(cells, straight.canvas);
    removeGrid(cells, straight.canvas);
    const result = drawGrey(cells, straight.canvas);
    const { canvas } = result;
    const toFlat = createReverseMapper(size, size, canvas, -tilt);
    const previewSize = chooseAnalysisSize(canvas);
    return {
      ...(await encode(result, cells)),
      preview: { grey: readGrey(resize(canvas, previewSize)), ...previewSize },
      resize: (factor) => encode(shrink(canvas, factor)),
      toOriginal: flat
        ? (point) => flat.toOriginal(toFlat(point))
        : createReverseMapper(image, size, canvas, -tilt),
    };
  };
}
