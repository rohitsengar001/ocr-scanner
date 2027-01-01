import { beforeAll, describe, expect, it, vi } from 'vitest';

import { createOcrClient, OcrError, type OcrClientOptions, type OcrEngine } from '../src/index';
import { blankImage, bytesOf, fakeEngine, HELLO } from './support/fixtures';

let image: Uint8Array;
beforeAll(async () => {
  image = await bytesOf(blankImage().png());
});

const setup = (recognize?: OcrEngine['recognize'], options: OcrClientOptions = {}) =>
  createOcrClient({ engine: fakeEngine(recognize), ...options });

/** Runs until its signal is aborted, like a real engine under load. */
const untilAborted: OcrEngine['recognize'] = (_image, { signal }) =>
  new Promise((_resolve, reject) => {
    signal.addEventListener('abort', () => reject(signal.reason as Error));
  });

describe('response', () => {
  it('follows the structure of Google Vision', async () => {
    const client = setup(undefined, { languages: ['en'] });
    const response = await client.documentTextDetection(image);

    expect(response.textAnnotations.map((item) => item.description)).toEqual([
      'Hello big\nworld',
      'Hello',
      'big',
      'world',
    ]);
    expect(response.textAnnotations[0]).toMatchObject({
      locale: 'en',
      boundingPoly: {
        vertices: [
          { x: 0, y: 0 },
          { x: 80, y: 0 },
          { x: 80, y: 30 },
          { x: 0, y: 30 },
        ],
      },
    });
    const page = response.fullTextAnnotation!.pages[0]!;
    expect(page).toMatchObject({ width: 100, height: 50 });
    const breaks = page.blocks[0]!.paragraphs[0]!.words.map(
      (word) => word.symbols.at(-1)!.property!.detectedBreak!.type,
    );
    expect(breaks).toEqual(['SPACE', 'EOL_SURE_SPACE', 'LINE_BREAK']);
    expect(response.lineAnnotations.map((line) => line.text)).toEqual(['Hello big', 'world']);
    expect(response.lineAnnotations[0]!.confidence).toBeCloseTo(0.8);
  });

  it('is empty when there is no text', async () => {
    expect(await setup(async () => ({ blocks: [] })).textDetection(image)).toEqual({
      textAnnotations: [],
      fullTextAnnotation: null,
      lineAnnotations: [],
    });
  });

  it('maps boxes back when a preprocessor resized the image', async () => {
    const client = setup(undefined, {
      preprocessor: async ({ bytes }) => ({ bytes, width: 200, height: 100 }),
    });
    const { textAnnotations } = await client.textDetection(image);
    expect(textAnnotations[1]!.boundingPoly.vertices[2]).toEqual({ x: 20, y: 5 });
  });
});

describe('languages', () => {
  const recognize = vi.fn<OcrEngine['recognize']>(async () => HELLO);
  const client = createOcrClient({
    engine: fakeEngine(recognize),
    languages: ['en', 'hi'],
  });

  it('uses every enabled language without hints', async () => {
    const { textAnnotations } = await client.textDetection(image);
    expect(recognize.mock.lastCall![1].languages).toEqual(['en', 'hi']);
    expect(textAnnotations[0]).not.toHaveProperty('locale');
  });

  it('detects the language by default, but not if there is a hint', async () => {
    for (const options of [{}, { languages: 'auto' as const }]) {
      const automatic = createOcrClient({ engine: fakeEngine(recognize), ...options });
      await automatic.textDetection(image);
      expect(recognize.mock.lastCall![1]).toMatchObject({ detectLanguage: true });
      expect(recognize.mock.lastCall![1].languages).toContain('hi');
      await automatic.textDetection(image, { languageHints: ['ta'] });
      expect(recognize.mock.lastCall![1].languages).toEqual(['ta']);
      expect(recognize.mock.lastCall![1]).not.toHaveProperty('detectLanguage');
    }
  });

  it.each(['hi', 'hi-IN', 'hin'])('accepts the hint %s', async (hint) => {
    await client.textDetection(image, { languageHints: [hint] });
    expect(recognize.mock.lastCall![1].languages).toEqual(['hi']);
  });

  it.each(['fr', '../../etc/passwd', 'constructor', ''])('rejects the hint "%s"', async (hint) => {
    await expect(client.textDetection(image, { languageHints: [hint] })).rejects.toMatchObject({
      code: 'INVALID_ARGUMENT',
    });
  });
});

describe('speed', () => {
  it('starts the engine while the image is cleaned up, and ignores errors of the start', async () => {
    const steps: string[] = [];
    const engine: OcrEngine = {
      ...fakeEngine(async () => {
        steps.push('recognize');
        return HELLO;
      }),
      prepare: async () => {
        steps.push('prepare');
        throw new Error('no worker');
      },
    };
    const client = createOcrClient({
      engine,
      preprocessor: async ({ bytes, width, height }) => {
        await new Promise((resolve) => setTimeout(resolve, 5));
        steps.push('clean-up');
        return { bytes, width, height };
      },
    });
    const { textAnnotations } = await client.textDetection(image);
    expect(textAnnotations).not.toHaveLength(0);
    expect(steps).toEqual(['prepare', 'clean-up', 'recognize']);
  });
});

describe('failures', () => {
  it('hides internal details from callers but reports them to onError', async () => {
    const cause = new Error('/srv/app/secret/path');
    const onError = vi.fn();
    const client = setup(() => Promise.reject(cause), { onError });
    const error = await client.textDetection(image).catch((e: unknown) => e as OcrError);
    expect(error).toMatchObject({ code: 'INTERNAL', message: 'Text recognition failed.', cause });
    expect(onError).toHaveBeenCalledWith(error);
  });

  it('stops the engine when an image takes too long', async () => {
    const client = setup(untilAborted, { limits: { timeoutMs: 20 } });
    await expect(client.textDetection(image)).rejects.toMatchObject({ code: 'DEADLINE_EXCEEDED' });
  });

  it('stops the engine when the caller cancels', async () => {
    const controller = new AbortController();
    const result = setup(untilAborted).textDetection(image, { signal: controller.signal });
    setTimeout(() => controller.abort(), 10);
    await expect(result).rejects.toBeInstanceOf(OcrError);
  });

  it('refuses work when the queue is full and recovers afterwards', async () => {
    let finish = (): void => undefined;
    const client = setup(() => new Promise((resolve) => (finish = () => resolve(HELLO))), {
      limits: { maxQueueSize: 1 },
    });
    const first = client.textDetection(image);
    const second = client.textDetection(image);
    await expect(client.textDetection(image)).rejects.toMatchObject({ code: 'RESOURCE_EXHAUSTED' });
    finish();
    await first;
    await vi.waitFor(() => {
      finish();
      return Promise.race([second, Promise.reject(new Error('pending'))]);
    });
  });

  it('rejects unsupported features and invalid options', async () => {
    await expect(
      setup().annotateImage({
        image: { content: image },
        features: [{ type: 'FACE_DETECTION' as never }],
      }),
    ).rejects.toMatchObject({ code: 'UNIMPLEMENTED' });
    await expect(
      setup().annotateImage({ image: { content: image }, features: [] }),
    ).rejects.toMatchObject({ code: 'INVALID_ARGUMENT' });
    expect(() => createOcrClient({ languages: [] })).toThrow(OcrError);
    expect(() => createOcrClient({ limits: { timeoutMs: 0 } })).toThrow(OcrError);
  });
});

describe('mistakes in plain JavaScript', () => {
  const features = [{ type: 'TEXT_DETECTION' }];

  it.each([
    ['nothing', undefined],
    ['no image', { features }],
    ['no features', { image: {} }],
    ['an empty feature', { image: {}, features: [null] }],
    ['hints as text', { image: {}, features, imageContext: { languageHints: 'en' } }],
  ])('explains a request with %s', async (_name, request) => {
    await expect(setup().annotateImage(request as never)).rejects.toMatchObject({
      code: 'INVALID_ARGUMENT',
    });
  });

  it.each([undefined, {}, { requests: 'all' }])('explains the batch %j', async (batch) => {
    await expect(setup().batchAnnotateImages(batch as never)).rejects.toThrow('must be a list');
  });

  it('explains wrong languages and ignores empty options', async () => {
    expect(() => createOcrClient({ languages: 'en' as never })).toThrow("must be 'auto' or a list");
    expect(() => createOcrClient({ languages: [null] as never })).toThrow('a list');
    const response = await setup().textDetection(image, null as never);
    expect(response.lineAnnotations).toHaveLength(2);
  });
});

it('does not collect listeners when many images wait', async () => {
  const onWarning = vi.fn();
  process.on('warning', onWarning);
  const client = setup();
  await Promise.all(Array.from({ length: 30 }, () => client.textDetection(image)));
  await new Promise((resolve) => setTimeout(resolve, 10));
  process.off('warning', onWarning);
  expect(onWarning).not.toHaveBeenCalled();
});

describe('batch', () => {
  const request = (content: Uint8Array) => ({
    image: { content },
    features: [{ type: 'TEXT_DETECTION' as const }],
  });

  it('reports failures per image and keeps the order', async () => {
    const { responses } = await setup().batchAnnotateImages({
      requests: [request(image), request(new Uint8Array(30)), request(image)],
    });
    expect(responses.map((response) => response.error?.code)).toEqual([undefined, 3, undefined]);
  });

  it('limits the number of images', async () => {
    const client = setup(undefined, { limits: { maxBatchSize: 1 } });
    await expect(
      client.batchAnnotateImages({ requests: [request(image), request(image)] }),
    ).rejects.toMatchObject({ code: 'INVALID_ARGUMENT' });
    await expect(client.batchAnnotateImages({ requests: [] })).rejects.toThrow(/1 to 1/);
  });
});

it('cancels running work and releases the engine on close', async () => {
  const engine = fakeEngine(untilAborted);
  const client = createOcrClient({ engine });
  const running = client.textDetection(image);
  const assertion = expect(running).rejects.toMatchObject({ code: 'CANCELLED' });
  await new Promise((resolve) => setTimeout(resolve, 10));
  await client.close();
  await assertion;
  expect(engine.disposed).toBe(true);
  await expect(client.textDetection(image)).rejects.toMatchObject({ code: 'CANCELLED' });
});
