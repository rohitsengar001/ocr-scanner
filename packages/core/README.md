# @rohitsengar001/ocr-scanner-core

Read text from images in Node.js and browsers, with an API modelled on Google Vision. No cloud account, no API key and no cost per image: images stay on your machines.

- Cleans up photos: perspective, shadows, tilt, small text and sideways pages
- Reads bills and forms row by row, in over 100 languages
- Returns the fields of Aadhaar, PAN and voter ID cards as keys and values
- Ships with TypeScript types, size limits, timeouts and a queue

Using a framework? Take the package for [Angular](https://www.npmjs.com/package/@rohitsengar001/ocr-scanner-angular), [NestJS](https://www.npmjs.com/package/@rohitsengar001/ocr-scanner-nestjs) or [Next.js](https://www.npmjs.com/package/@rohitsengar001/ocr-scanner-nextjs) instead.

## Try it before you install

**[Open the playground](https://rohitsengar001.github.io/ocr-scanner/playground)**, choose a sample or your own image, and see the text, the fields and the JSON that your code would get. The tab _Your code_ shows the matching code for your framework. Everything runs in your browser, so your image stays on your device.

[![The playground with a photographed bill: each line of text is outlined and listed with its confidence](https://rohitsengar001.github.io/ocr-scanner/playground.png)](https://rohitsengar001.github.io/ocr-scanner/playground)

## Install

Needs Node.js 22.12 or newer, or a current browser.

```bash
npm install @rohitsengar001/ocr-scanner-core sharp @tesseract.js-data/eng
```

`sharp` cleans up images on servers. `@tesseract.js-data/eng` is the English model, so that nothing is downloaded at run time. Both are optional but recommended.

## Quick start

```js
// scan.mjs
import { readFile } from 'node:fs/promises';
import { createOcrClient } from '@rohitsengar001/ocr-scanner-core';

const client = createOcrClient({ languages: ['en'] });

const { fullTextAnnotation } = await client.documentTextDetection(await readFile('invoice.png'));
console.log(fullTextAnnotation?.text ?? 'No text found');

await client.close();
```

Create one client per application and keep it, because starting the engine takes time. The image can be a `Buffer`, `Uint8Array`, `ArrayBuffer`, `Blob`, `File`, base64 string or `data:` URL. Paths and web addresses are refused for security.

## The result

For a photo of a bill, `fullTextAnnotation.text` is the whole text, row by row:

```text
Corner Cafe
14 Station Road, Pune
Bill no. 2094 12/03/2026
Item Qty Amount
Masala tea 4 80.00
Veg sandwich 2 240.00
…
Total 682.50
```

| Field                | Contains                                                                            |
| -------------------- | ----------------------------------------------------------------------------------- |
| `fullTextAnnotation` | `text`, and `pages` with blocks, paragraphs, words and symbols. `null` without text |
| `lineAnnotations`    | Every line with its `text`, `confidence` (0 to 1) and position                      |
| `textAnnotations`    | The whole text first, then every word with its position                             |
| `document`           | The fields of an ID card, if you asked for them                                     |

Apart from `lineAnnotations` and `document`, this is the format of Google Vision.

## Aadhaar, PAN and voter ID as keys and values

Name the cards you expect, and get their fields without searching the text:

```js
const client = createOcrClient({ languages: ['en', 'hi'], documents: ['aadhaar', 'pan'] });
const { document } = await client.documentTextDetection(image);
```

```json
{
  "type": "pan",
  "fields": {
    "number": "ABCPE1234F",
    "name": "RAHUL SHARMA",
    "fatherName": "SURESH KUMAR SHARMA",
    "dateOfBirth": "1990-08-15"
  },
  "confidence": { "number": 0.91, "name": 0.96, "fatherName": 0.96, "dateOfBirth": 0.96 },
  "isNumberValid": true
}
```

`isNumberValid` checks the form of the number. It does not prove that a card is real. See [all fields and the rules for personal data](https://github.com/rohitsengar001/ocr-scanner/blob/main/docs/documents.md).

## Main options

| Option                 | Default   | Purpose                                                |
| ---------------------- | --------- | ------------------------------------------------------ |
| `languages`            | `'auto'`  | Languages that may be used                             |
| `documents`            | none      | `'aadhaar'`, `'pan'`, `'voterId'`                      |
| `preprocessor`         | automatic | Image clean-up. `false` turns it off                   |
| `limits.maxImageBytes` | 10 MiB    | Largest image file                                     |
| `limits.timeoutMs`     | 60 000    | Longest processing time per image                      |
| `onError`              | none      | Called for every failed image, for example for logging |

The [core guide](https://github.com/rohitsengar001/ocr-scanner/blob/main/docs/core.md#options) lists all of them, and shows batches, cancelling, and the use with Express and Fastify.

## Errors

```js
import { isOcrError } from '@rohitsengar001/ocr-scanner-core';

try {
  await client.documentTextDetection(image);
} catch (error) {
  if (isOcrError(error)) console.error(error.code, error.message);
}
```

The most common codes are `INVALID_ARGUMENT` (not a usable image), `RESOURCE_EXHAUSTED` (too many images are waiting) and `DEADLINE_EXCEEDED` (timeout). `error.message` is safe to show to users.

## Good to know

- **Images:** PNG, JPEG and WebP, up to 10 MiB by default. PDF files are not supported.
- **Languages:** over 100. Name the ones you expect, such as `['en', 'hi']`, for faster and better results. See [languages](https://github.com/rohitsengar001/ocr-scanner/blob/main/docs/languages-and-offline.md).
- **Accuracy:** good on printed text, including tilted, shadowed or small text. Handwriting and decorative fonts are not reliable. Try your own images in the [playground](https://rohitsengar001.github.io/ocr-scanner/playground) first.

## Documentation

- [Playground](https://rohitsengar001.github.io/ocr-scanner/playground): test your own images in the browser
- [Core guide](https://github.com/rohitsengar001/ocr-scanner/blob/main/docs/core.md) with all options
- [Aadhaar, PAN and voter ID](https://github.com/rohitsengar001/ocr-scanner/blob/main/docs/documents.md)
- [Better results](https://github.com/rohitsengar001/ocr-scanner/blob/main/docs/image-quality.md)
- [Languages and offline use](https://github.com/rohitsengar001/ocr-scanner/blob/main/docs/languages-and-offline.md)
- [Security guide](https://github.com/rohitsengar001/ocr-scanner/blob/main/docs/security-guide.md)
- [Move from Google Vision](https://github.com/rohitsengar001/ocr-scanner/blob/main/docs/migrating-from-google-vision.md)
- [Troubleshooting](https://github.com/rohitsengar001/ocr-scanner/blob/main/docs/troubleshooting.md)

Found a problem? [Open an issue](https://github.com/rohitsengar001/ocr-scanner/issues). Please do not attach real ID cards.

## License

MIT. Not affiliated with or endorsed by Google.
