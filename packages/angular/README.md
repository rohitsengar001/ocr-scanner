# @rohitsengar001/ocr-scanner-angular

Read text from images in Angular 20, 21 and 22, entirely in the browser or on your own server. No cloud account, no API key and no cost per image.

- A directive for file inputs, and a service with observables
- The same code for the browser and for a server
- Returns the fields of Aadhaar, PAN and voter ID cards as keys and values
- Works with and without zone.js

## Try it before you install

**[Open the playground](https://rohitsengar001.github.io/ocr-scanner/playground)**, choose a sample or your own image, and see the text, the fields and the JSON that your code would get. The tab _Your code_ shows the matching code for your framework. Everything runs in your browser, so your image stays on your device.

[![The playground with a photographed bill: each line of text is outlined and listed with its confidence](https://rohitsengar001.github.io/ocr-scanner/playground.png)](https://rohitsengar001.github.io/ocr-scanner/playground)

## Install

```bash
npm install @rohitsengar001/ocr-scanner-angular
```

## Quick start

**1. Choose where images are read.** In the browser, they never leave the device:

```ts
// app.config.ts
import type { ApplicationConfig } from '@angular/core';
import { provideOcr } from '@rohitsengar001/ocr-scanner-angular';

export const appConfig: ApplicationConfig = {
  providers: [provideOcr({ local: { languages: ['en'] } })],
};
```

Or on your server, with the endpoint of the [NestJS](https://www.npmjs.com/package/@rohitsengar001/ocr-scanner-nestjs) or [Next.js](https://www.npmjs.com/package/@rohitsengar001/ocr-scanner-nextjs) package:

```ts
providers: [provideHttpClient(), provideOcr({ endpoint: '/api/ocr' })];
```

**2. Add the directive to a file input:**

```ts
// scanner.component.ts
import { Component, signal } from '@angular/core';
import {
  OcrFileInputDirective,
  type AnnotateImageResponse,
} from '@rohitsengar001/ocr-scanner-angular';

@Component({
  selector: 'app-scanner',
  imports: [OcrFileInputDirective],
  template: `
    <input
      type="file"
      accept="image/png,image/jpeg,image/webp"
      ocrFileInput
      #ocr="ocrFileInput"
      (scanned)="show($event)"
      (scanFailed)="text.set($event.message)"
    />
    @if (ocr.scanning()) {
      <p>Reading…</p>
    }
    <pre>{{ text() }}</pre>
  `,
})
export class ScannerComponent {
  protected readonly text = signal('');

  protected show(result: AnnotateImageResponse): void {
    this.text.set(result.fullTextAnnotation?.text ?? 'No text found');
  }
}
```

**3. Avoid a build warning** if you read images in the browser. Add this to the build options in `angular.json`:

```json
"allowedCommonJsDependencies": ["tesseract.js", "regenerator-runtime/runtime"]
```

The browser loads the engine and the language model from the jsDelivr CDN, about 7 MB for English, and keeps the model for the next time. For production, [host these files yourself](https://github.com/rohitsengar001/ocr-scanner/blob/main/docs/languages-and-offline.md#browsers).

## Use the service

For camera pictures, or drag and drop:

```ts
private readonly ocr = inject(OcrService);

scan(image: Blob): void {
  this.ocr.documentTextDetection(image).subscribe({
    next: (result) => this.text.set(result.fullTextAnnotation?.text ?? ''),
    error: (error: OcrError) => this.text.set(error.message),
  });
}
```

A scan starts when you subscribe, and stops when you unsubscribe.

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

```html
<input type="file" ocrFileInput [documents]="['aadhaar', 'pan']" (scanned)="show($event)" />
```

The fields are in `result.document`:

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

## The directive

| Member          | Kind   | Purpose                                                 |
| --------------- | ------ | ------------------------------------------------------- |
| `scanned`       | output | The result                                              |
| `scanFailed`    | output | An `OcrError` with a `code` and a `message` for users   |
| `scanning`      | signal | `true` while an image is read                           |
| `documents`     | input  | `aadhaar`, `pan`, `voterId`                             |
| `languageHints` | input  | Languages of the image, out of those you enabled        |
| `feature`       | input  | `DOCUMENT_TEXT_DETECTION` (default) or `TEXT_DETECTION` |

## Good to know

- **Images:** PNG, JPEG and WebP, up to 10 MiB by default. PDF files are not supported.
- **Languages:** over 100. Name the ones you expect, such as `['en', 'hi']`, for faster and better results. See [languages](https://github.com/rohitsengar001/ocr-scanner/blob/main/docs/languages-and-offline.md).
- **Accuracy:** good on printed text, including tilted, shadowed or small text. Handwriting and decorative fonts are not reliable. Try your own images in the [playground](https://rohitsengar001.github.io/ocr-scanner/playground) first.
- **Trust:** users can manipulate results from their own browser. Read the image on your server if the result matters, for example for payments.

## Documentation

- [Playground](https://rohitsengar001.github.io/ocr-scanner/playground): test your own images in the browser
- [Angular guide](https://github.com/rohitsengar001/ocr-scanner/blob/main/docs/angular.md): service, server-side rendering and tests
- [Aadhaar, PAN and voter ID](https://github.com/rohitsengar001/ocr-scanner/blob/main/docs/documents.md)
- [Better results](https://github.com/rohitsengar001/ocr-scanner/blob/main/docs/image-quality.md)
- [Languages and offline use](https://github.com/rohitsengar001/ocr-scanner/blob/main/docs/languages-and-offline.md)
- [Security guide](https://github.com/rohitsengar001/ocr-scanner/blob/main/docs/security-guide.md)
- [Troubleshooting](https://github.com/rohitsengar001/ocr-scanner/blob/main/docs/troubleshooting.md)

Found a problem? [Open an issue](https://github.com/rohitsengar001/ocr-scanner/issues). Please do not attach real ID cards.

## License

MIT. Not affiliated with or endorsed by Google.
