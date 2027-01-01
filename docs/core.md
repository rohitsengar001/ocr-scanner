# Core guide

`@rohitsengar001/ocr-scanner-core` works in Node.js 22.12 or newer and in current browsers. The framework packages build on it and export everything it contains.

## Install

```bash
npm install @rohitsengar001/ocr-scanner-core sharp @tesseract.js-data/eng
```

`sharp` and the language package are optional but recommended on servers. [Image clean-up](image-quality.md) turns on by itself when `sharp` is installed.

## Recognise an image

```ts
import { createOcrClient } from '@rohitsengar001/ocr-scanner-core';

const client = createOcrClient({ languages: ['en'] });

const result = await client.documentTextDetection(image);
```

Create **one client per application** and keep it. The first scan starts the engine, and later scans reuse it. Call `await client.close()` before your program ends, because the workers keep the process alive.

`image` can be a `Buffer`, `Uint8Array`, `ArrayBuffer`, `Blob`, `File`, base64 string or `data:` URL that holds a PNG, JPEG or WebP. File paths and web addresses are refused [on purpose](security-guide.md#what-is-built-in).

## Recognise several images

```ts
const { responses } = await client.batchAnnotateImages({
  requests: images.map((content) => ({
    image: { content },
    features: [{ type: 'DOCUMENT_TEXT_DETECTION' }],
  })),
});

for (const { error, fullTextAnnotation } of responses) {
  console.log(error ? error.message : fullTextAnnotation?.text);
}
```

One damaged image does not affect the others: its response has an `error` instead. The responses are in the order of the requests.

## Cancel

```ts
const result = await client.documentTextDetection(image, {
  signal: AbortSignal.timeout(5_000),
});
```

Cancelling stops the engine right away, so it does not keep using the processor.

## Handle errors

```ts
import { isOcrError } from '@rohitsengar001/ocr-scanner-core';

try {
  await client.documentTextDetection(image);
} catch (error) {
  if (isOcrError(error) && error.code === 'INVALID_ARGUMENT') {
    // The message is safe to show, for example "Unsupported image. Use PNG, JPEG or WebP."
  }
}
```

| `code`               | Meaning                                                   | What to do            |
| -------------------- | --------------------------------------------------------- | --------------------- |
| `INVALID_ARGUMENT`   | Damaged, unsupported or oversized image, or wrong options | Ask for another image |
| `UNIMPLEMENTED`      | A feature other than text detection was requested         | Fix the request       |
| `RESOURCE_EXHAUSTED` | Too many images are waiting                               | Try again later       |
| `DEADLINE_EXCEEDED`  | The image took longer than `timeoutMs`                    | Use a smaller image   |
| `CANCELLED`          | The signal was aborted or the client is closed            | Usually nothing       |
| `UNAVAILABLE`        | The engine, a language model or the endpoint is missing   | See `error.cause`     |
| `UNAUTHENTICATED`    | Remote client only: the endpoint wants you to sign in     | Sign in               |
| `PERMISSION_DENIED`  | Remote client only: the endpoint refused access           | Check the permissions |
| `INTERNAL`           | Something unexpected                                      | See `error.cause`     |

`error.message` never contains internal details. `error.cause` does, so log it but do not send it to users.

## Use an endpoint instead

`createRemoteOcrClient` has the same methods but sends the images to an [OCR endpoint](http-api.md):

```ts
import { createRemoteOcrClient } from '@rohitsengar001/ocr-scanner-core';

const client = createRemoteOcrClient({
  endpoint: 'https://api.example.com/ocr',
  headers: async () => ({ authorization: `Bearer ${await getToken()}` }),
});
```

## Express, Fastify and others

```ts
import express from 'express';
import { createOcrClient } from '@rohitsengar001/ocr-scanner-core';
import { parseBatchAnnotateRequest, toErrorResponse } from '@rohitsengar001/ocr-scanner-core/http';

const client = createOcrClient();
const app = express();

app.post('/ocr', requireLogin, express.json({ limit: '20mb' }), async (request, response) => {
  try {
    response.json(await client.batchAnnotateImages(parseBatchAnnotateRequest(request.body)));
  } catch (error) {
    const { status, body } = toErrorResponse(error);
    response.status(status).json(body);
  }
});
```

`requireLogin` stands for your own access check. Do not leave it out.

## Options

### `createOcrClient(options)`

| Option                  | Default           | Purpose                                                                                |
| ----------------------- | ----------------- | -------------------------------------------------------------------------------------- |
| `languages`             | `'auto'`          | [Languages](languages-and-offline.md) that callers may use                             |
| `documents`             | none              | [Documents](documents.md) whose fields are returned: `'aadhaar'`, `'pan'`, `'voterId'` |
| `preprocessor`          | automatic         | [Image clean-up](image-quality.md). `false` turns it off                               |
| `engine`                | `TesseractEngine` | The [recognition engine](custom-engine.md)                                             |
| `onError`               | none              | Called for every failed image, also inside a batch. Use it for logging                 |
| `limits.maxImageBytes`  | 10 MiB            | Largest image file                                                                     |
| `limits.maxImagePixels` | 40 million        | Largest width × height                                                                 |
| `limits.maxBatchSize`   | 16                | Most images per batch                                                                  |
| `limits.maxQueueSize`   | 32                | Most images waiting for a worker                                                       |
| `limits.timeoutMs`      | 60 000            | Longest processing time per image, without waiting                                     |

### `new TesseractEngine(options)`

| Option               | Default                | Purpose                                                               |
| -------------------- | ---------------------- | --------------------------------------------------------------------- |
| `workers`            | 1                      | Images processed at the same time. Do not exceed your processor cores |
| `deskew`             | `true`                 | Straightens text that is tilted slightly                              |
| `autoRotate`         | `true`                 | Tries other directions if a page is hardly readable                   |
| `languageDataPath`   | automatic              | Directory (Node.js) or URL (browser) of the language models           |
| `cachePath`          | `~/.cache/ocr-scanner` | Node.js: where language models are kept                               |
| `allowDownload`      | `true`                 | Node.js: set to `false` to forbid downloads                           |
| `languageDataSha256` | none                   | Node.js: expected checksums of the model files                        |
| `workerPath`         | jsDelivr CDN           | Browser: URL of the worker script                                     |
| `corePath`           | jsDelivr CDN           | Browser: URL of the engine files                                      |

## Entry points

| Import                                               | Contents                                          |
| ---------------------------------------------------- | ------------------------------------------------- |
| `@rohitsengar001/ocr-scanner-core`                   | Clients, engine, errors and types                 |
| `@rohitsengar001/ocr-scanner-core/http`              | `parseBatchAnnotateRequest` and `toErrorResponse` |
| `@rohitsengar001/ocr-scanner-core/preprocess/sharp`  | Image clean-up for Node.js                        |
| `@rohitsengar001/ocr-scanner-core/preprocess/canvas` | Image clean-up for browsers                       |
