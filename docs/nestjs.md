# NestJS guide

Works with NestJS 10, 11 and 12, with Express and Fastify.

## Install

```bash
npm install @rohitsengar001/ocr-scanner-nestjs sharp @tesseract.js-data/eng
```

## 1. Register the module

```ts
import { Module } from '@nestjs/common';
import { OcrModule } from '@rohitsengar001/ocr-scanner-nestjs';

@Module({
  imports: [OcrModule.forRoot({ languages: ['en'] })],
})
export class AppModule {}
```

All [client options](core.md#options) are available. [Image clean-up](image-quality.md) turns on by itself when `sharp` is installed. Add `isGlobal: true` to use the service in every module.

Call `app.enableShutdownHooks()` in `main.ts`, so that the workers stop when the process is asked to end.

### Options from a config service

```ts
OcrModule.forRootAsync({
  imports: [ConfigModule],
  inject: [ConfigService],
  useFactory: (config: ConfigService) => ({
    languages: config.getOrThrow<string>('OCR_LANGUAGES').split(','),
  }),
});
```

## 2. Choose a workflow

### Workflow A: scan an uploaded file

Use this for your own business logic. It needs `npm install --save-dev @types/multer`.

```ts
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

@Controller('receipts')
@UseGuards(AuthGuard) // your own guard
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

`OcrErrorInterceptor` turns errors into matching HTTP responses, for example 400 for a file that is not an image. Without it, Nest answers 500.

You do not need to check the file type yourself. The package looks at the content, and ignores the file name and the type that the browser claims.

### Workflow B: a ready-made endpoint

Use this as the backend of the [Angular](angular.md) package, or of code written for Google Vision.

```ts
import { createOcrController, OcrModule } from '@rohitsengar001/ocr-scanner-nestjs';

@Module({
  imports: [OcrModule.forRoot()],
  controllers: [createOcrController({ path: 'ocr', guards: [AuthGuard] })],
})
export class AppModule {}
```

`POST /ocr` now accepts the [HTTP API](http-api.md). `guards` is required, because recognition is costly and an open endpoint invites abuse. Pass `[]` if the endpoint should really be public.

**Raise the body limit.** Nest accepts only 100 kB of JSON by default, which is too small for images:

```ts
// main.ts, Express
const app = await NestFactory.create<NestExpressApplication>(AppModule);
app.useBodyParser('json', { limit: '20mb' });
app.enableShutdownHooks();
await app.listen(3000);
```

```ts
// main.ts, Fastify
const app = await NestFactory.create<NestFastifyApplication>(
  AppModule,
  new FastifyAdapter({ bodyLimit: 20 * 1024 * 1024 }),
);
```

If the endpoint is on another domain than your frontend, also call `app.enableCors({ origin: 'https://app.example.com' })`.

### Workflow C: scan in the background

For many or large images, answer at once and scan in a queue such as BullMQ. `OcrService` works in any provider:

```ts
@Processor('scans')
export class ScanProcessor extends WorkerHost {
  constructor(private readonly ocr: OcrService) {
    super();
  }

  async process(job: Job<{ image: string }>): Promise<string> {
    const { fullTextAnnotation } = await this.ocr.documentTextDetection(job.data.image);
    return fullTextAnnotation?.text ?? '';
  }
}
```

## Limit the number of requests

Add a rate limit with `@nestjs/throttler`. It works as a guard:

```ts
createOcrController({ guards: [AuthGuard, ThrottlerGuard] });
```

## Test your code

Replace the engine, so that tests are fast and predictable:

```ts
import type { OcrEngine } from '@rohitsengar001/ocr-scanner-nestjs';

const engine: OcrEngine = {
  concurrency: 1,
  recognize: async () => ({ blocks: [] }),
  dispose: async () => undefined,
};

await Test.createTestingModule({ imports: [OcrModule.forRoot({ engine })] }).compile();
```

## API

| Export                | Purpose                                                                        |
| --------------------- | ------------------------------------------------------------------------------ |
| `OcrModule`           | `forRoot(options)` and `forRootAsync(options)`                                 |
| `OcrService`          | The [client methods](core.md). Logs server-side failures with the Nest logger  |
| `createOcrController` | Creates the endpoint. Options: `guards` (required) and `path` (default: `ocr`) |
| `OcrErrorInterceptor` | Maps an `OcrError` to an HTTP response                                         |
| `OCR_MODULE_OPTIONS`  | Injection token of the options                                                 |

Everything from `@rohitsengar001/ocr-scanner-core` and `createSharpPreprocessor` is exported as well.
