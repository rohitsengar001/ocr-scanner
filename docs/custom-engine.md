# Use another OCR engine

You can replace Tesseract, for example with a neural network or a cloud service. Validation, limits, the queue, the HTTP API and your own code stay the same.

## Write an engine

Implement `OcrEngine`. You only provide words and their boxes; everything else in the response is derived from them.

```ts
import type { EngineResult, OcrEngine } from '@rohitsengar001/ocr-scanner-core';

export class MyEngine implements OcrEngine {
  /** How many images may be processed at the same time. */
  readonly concurrency = 4;

  async recognize(image, { feature, languages, signal }): Promise<EngineResult> {
    const words = await runMyModel(image.bytes, { languages, signal });
    return {
      blocks: [
        {
          paragraphs: [
            {
              lines: [
                {
                  words: words.map((word) => ({
                    text: word.text,
                    confidence: word.probability, // 0 to 1
                    box: [
                      { x: word.left, y: word.top },
                      { x: word.right, y: word.top },
                      { x: word.right, y: word.bottom },
                      { x: word.left, y: word.bottom },
                    ],
                  })),
                },
              ],
            },
          ],
        },
      ],
    };
  }

  async dispose(): Promise<void> {
    // Release models, workers and connections.
  }
}
```

```ts
const client = createOcrClient({ engine: new MyEngine() });
```

Your engine receives the original image, because other engines may not need the built-in [clean-up](image-quality.md). To use it, add `preprocessor: createSharpPreprocessor()` from `@rohitsengar001/ocr-scanner-core/preprocess/sharp`, or `createCanvasPreprocessor()` from `@rohitsengar001/ocr-scanner-core/preprocess/canvas` in browsers.

## Rules

- **Stop when `signal` is aborted.** This happens on timeouts and when the caller cancels. `deadline` tells you when the timeout will happen, in case you want to skip optional work.
- **Return boxes in pixels** of the upright image with the given `width` and `height`.
- **Respect `image.orientation`.** It is 1 if you use a `preprocessor`. Otherwise the image may be stored sideways, and you need to turn it.
- **Report the order you want to read in.** Blocks and lines are joined in the order you return them.
- **Set `spaceAfter: false`** on a word if no space follows it, as in Thai. Spaces inside Chinese and Japanese text are left out automatically.
- **Expect many `languages` if `detectLanguage` is set.** Nobody has chosen one then, and the list holds one language per script.
- **Set `language`** in the result if your engine detects it. It becomes `locale` in the response.
- **Add `prepare(context)`** if your engine takes long to start. It is called while the image is still being cleaned up, so both happen at the same time. Errors in it are ignored, because `recognize` will run into them as well.
- **Throw an `OcrError`** if callers should see a specific message. Other errors become a general `INTERNAL` error, and `onError` receives the details.

## Use a cloud service

Keep the key on your server, and tell your users that images leave your systems. If you wrap Google Vision, set `concurrency` to the number of parallel requests you want to pay for, and map its `fullTextAnnotation` to blocks, paragraphs and words.

## Write your own clean-up

A preprocessor is a function. Return `toOriginal` if you do more than resize, so that boxes can be mapped back:

```ts
import type { ImagePreprocessor } from '@rohitsengar001/ocr-scanner-core';

const crop: ImagePreprocessor = async (image, signal) => ({
  bytes: await cropTopHalf(image.bytes, signal),
  width: image.width,
  height: image.height / 2,
  toOriginal: (point) => point,
});
```

The built-in engine works better with some scripts if you also return `resize` and `preview`. See the comments in the types.
