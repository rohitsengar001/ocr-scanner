# ocr-scanner

Read text from images on your own servers or in the browser, with an API modelled on Google Vision.

- **No cloud account, no API key, no cost per image.** Images stay on your machines.
- **Familiar API.** Requests and responses follow Google Vision's text detection, down to the JSON.
- **Made for your framework.** Angular, NestJS and Next.js packages, or plain Node.js and browsers.
- **Over 100 languages.** Finds out the script by itself, even with several on one page.
- **Image clean-up included.** Cuts out photographed cards and paper, and corrects perspective, shadows, tilt, tiny text, and sideways or upside-down pages.
- **Reads bills and forms row by row.** Works with and without lines around the cells.
- **Indian ID cards as keys and values.** Name, number, date of birth and more from [Aadhaar, PAN and voter ID](docs/documents.md) cards.
- **Secure defaults.** Size limits, timeouts, queues and access control are in place from the start.

**[Try it in your browser](https://rohitsengar001.github.io/ocr-scanner/playground)** with your own image. It stays on your device.

## Packages

| Package                                                   | Use it for                                | Guide                      |
| --------------------------------------------------------- | ----------------------------------------- | -------------------------- |
| [`@rohitsengar001/ocr-scanner-angular`](packages/angular) | Angular 20 to 22: service and directive   | [Angular](docs/angular.md) |
| [`@rohitsengar001/ocr-scanner-nestjs`](packages/nestjs)   | NestJS 10 to 12: module and endpoint      | [NestJS](docs/nestjs.md)   |
| [`@rohitsengar001/ocr-scanner-nextjs`](packages/nextjs)   | Next.js 15 and 16: route handler and hook | [Next.js](docs/nextjs.md)  |
| [`@rohitsengar001/ocr-scanner-core`](packages/core)       | Node.js 22.12 or newer, and any browser   | [Core](docs/core.md)       |

## Try it

```bash
npm install @rohitsengar001/ocr-scanner-core sharp @tesseract.js-data/eng
```

```js
// scan.mjs
import { readFile } from 'node:fs/promises';
import { createOcrClient } from '@rohitsengar001/ocr-scanner-core';

const client = createOcrClient({ languages: ['en'] });

const { fullTextAnnotation } = await client.documentTextDetection(await readFile('invoice.png'));
console.log(fullTextAnnotation?.text ?? 'No text found');

await client.close();
```

## How accurate is it?

Recognition runs on [Tesseract](https://github.com/tesseract-ocr/tesseract), the leading classic open-source engine. It is good at printed text. **Expect Google Vision to do better** on handwriting, decorative fonts and busy photos. If you need that, you can [plug in another engine](docs/custom-engine.md) and keep the rest of your code.

Clean-up makes a large difference on imperfect images. Share of wrong characters in the [benchmark](scripts/benchmark.mjs), which uses generated images of printed English:

| Image                        | Plain | With clean-up |
| ---------------------------- | ----: | ------------: |
| Clean scan                   |  0.0% |          0.0% |
| Text 8 pixels high           | 19.4% |          1.3% |
| Strong shadow                | 35.5% |          0.0% |
| Tilted by 8°                 |  100% |          0.0% |
| White on transparent         | 32.9% |          0.0% |
| **Average of all 14 images** | 13.6% |          0.1% |

It also reads other scripts: the average over 48 languages is below 2%, with [weaker results for a few](docs/languages-and-offline.md#how-well-does-it-work).

Real photos are harder than generated images. Test with your own before you rely on the results.

## Documentation

**Start here**

- [Playground](https://rohitsengar001.github.io/ocr-scanner/playground): test your own images in the browser
- [Getting started](docs/getting-started.md): choose a package and where to run recognition

**Guides**

- [Angular](docs/angular.md), [NestJS](docs/nestjs.md), [Next.js](docs/nextjs.md), [Core](docs/core.md)
- [Aadhaar, PAN and voter ID](docs/documents.md)
- [Better results](docs/image-quality.md)
- [Languages and offline use](docs/languages-and-offline.md)
- [Use another OCR engine](docs/custom-engine.md)
- [Move from Google Vision](docs/migrating-from-google-vision.md)

**Reference**

- [HTTP API](docs/http-api.md)
- [Security guide](docs/security-guide.md)
- [Troubleshooting](docs/troubleshooting.md)

**For maintainers**

- [Architecture](docs/architecture.md), [Publishing](docs/publishing.md), [Contributing](CONTRIBUTING.md)

## License

[MIT](LICENSE). Not affiliated with or endorsed by Google. Google Vision is a trademark of Google LLC.
