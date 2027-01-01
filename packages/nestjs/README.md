# @rohitsengar001/ocr-scanner-nestjs

Read text from images in NestJS 10, 11 and 12, with Express or Fastify. The API is modelled on Google Vision, but needs no cloud account and no API key: images stay on your server.

- `OcrService` for your own controllers, queues and providers
- A ready-made endpoint that speaks the JSON of Google Vision
- Returns the fields of Aadhaar, PAN and voter ID cards as keys and values
- Size limits, timeouts and a queue are on from the start

## Try it before you install

**[Open the playground](https://rohitsengar001.github.io/ocr-scanner/playground)**, choose a sample or your own image, and see the text, the fields and the JSON that your code would get. The tab _Your code_ shows the matching code for your framework. Everything runs in your browser, so your image stays on your device.

[![The playground with a photographed bill: each line of text is outlined and listed with its confidence](https://rohitsengar001.github.io/ocr-scanner/playground.png)](https://rohitsengar001.github.io/ocr-scanner/playground)

## Install

Needs Node.js 22.12 or newer.

```bash
npm install @rohitsengar001/ocr-scanner-nestjs sharp @tesseract.js-data/eng
```

`sharp` cleans up images. `@tesseract.js-data/eng` is the English model, so that nothing is downloaded at run time.

## Quick start

Register the module:

```ts
// app.module.ts
import { Module } from '@nestjs/common';
import { OcrModule } from '@rohitsengar001/ocr-scanner-nestjs';
import { ReceiptsController } from './receipts.controller';

@Module({
  imports: [OcrModule.forRoot({ languages: ['en'] })],
  controllers: [ReceiptsController],
})
export class AppModule {}
```

Scan an uploaded file (with `npm install --save-dev @types/multer`):

```ts
// receipts.controller.ts
import {
  BadRequestException,
  Controller,
  Post,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { OcrErrorInterceptor, OcrService } from '@rohitsengar001/ocr-scanner-nestjs';
import { AuthGuard } from './auth.guard'; // your own guard

@Controller('receipts')
@UseGuards(AuthGuard)
@UseInterceptors(OcrErrorInterceptor)
export class ReceiptsController {
  constructor(private readonly ocr: OcrService) {}

  @Post()
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 10 * 1024 * 1024, files: 1 } }))
  async scan(@UploadedFile() file?: Express.Multer.File) {
    if (!file) throw new BadRequestException('Attach an image as "file".');
    const { fullTextAnnotation } = await this.ocr.documentTextDetection(file.buffer);
    return { text: fullTextAnnotation?.text ?? '' };
  }
}
```

```bash
curl -F file=@invoice.png http://localhost:3000/receipts
```

`OcrErrorInterceptor` answers with a matching status, such as 400 for a file that is not an image. Call `app.enableShutdownHooks()` in `main.ts`, so that the workers stop together with your app.

## A ready-made endpoint

For the [Angular package](https://www.npmjs.com/package/@rohitsengar001/ocr-scanner-angular), or for code written for Google Vision, you need no controller of your own:

```ts
import { createOcrController, OcrModule } from '@rohitsengar001/ocr-scanner-nestjs';

@Module({
  imports: [OcrModule.forRoot({ languages: ['en'] })],
  controllers: [createOcrController({ path: 'ocr', guards: [AuthGuard] })],
})
export class AppModule {}
```

`guards` is required, because an open endpoint invites abuse. Nest accepts only 100 kB of JSON by default, so raise the limit in `main.ts`:

```ts
const app = await NestFactory.create<NestExpressApplication>(AppModule);
app.useBodyParser('json', { limit: '20mb' });
```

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

```ts
OcrModule.forRoot({ languages: ['en', 'hi'], documents: ['aadhaar', 'pan'] });

const { document } = await this.ocr.documentTextDetection(file.buffer);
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

## API

| Export                | Purpose                                               |
| --------------------- | ----------------------------------------------------- |
| `OcrModule`           | `forRoot(options)` and `forRootAsync(options)`        |
| `OcrService`          | `documentTextDetection`, `textDetection`, batches     |
| `createOcrController` | The endpoint. Options: `guards` (required) and `path` |
| `OcrErrorInterceptor` | Turns an OCR error into an HTTP response              |

The module takes all [client options](https://github.com/rohitsengar001/ocr-scanner/blob/main/docs/core.md#options), and `isGlobal: true`.

## Good to know

- **Images:** PNG, JPEG and WebP, up to 10 MiB by default. PDF files are not supported.
- **Languages:** over 100. Name the ones you expect, such as `['en', 'hi']`, for faster and better results. See [languages](https://github.com/rohitsengar001/ocr-scanner/blob/main/docs/languages-and-offline.md).
- **Accuracy:** good on printed text, including tilted, shadowed or small text. Handwriting and decorative fonts are not reliable. Try your own images in the [playground](https://rohitsengar001.github.io/ocr-scanner/playground) first.

## Documentation

- [Playground](https://rohitsengar001.github.io/ocr-scanner/playground): test your own images in the browser
- [NestJS guide](https://github.com/rohitsengar001/ocr-scanner/blob/main/docs/nestjs.md): configuration, endpoint, queues, rate limits and tests
- [HTTP API](https://github.com/rohitsengar001/ocr-scanner/blob/main/docs/http-api.md)
- [Aadhaar, PAN and voter ID](https://github.com/rohitsengar001/ocr-scanner/blob/main/docs/documents.md)
- [Languages and offline use](https://github.com/rohitsengar001/ocr-scanner/blob/main/docs/languages-and-offline.md)
- [Security guide](https://github.com/rohitsengar001/ocr-scanner/blob/main/docs/security-guide.md)
- [Troubleshooting](https://github.com/rohitsengar001/ocr-scanner/blob/main/docs/troubleshooting.md)

Found a problem? [Open an issue](https://github.com/rohitsengar001/ocr-scanner/issues). Please do not attach real ID cards.

## License

MIT. Not affiliated with or endorsed by Google.
