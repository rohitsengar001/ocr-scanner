# Angular guide

Works with Angular 20, 21 and 22, with and without zone.js.

## Install

```bash
npm install @rohitsengar001/ocr-scanner-angular
```

## 1. Configure

Choose where recognition runs. The rest of your code is the same for both.

### On your server

```ts
// app.config.ts
import { provideHttpClient } from '@angular/common/http';
import { provideOcr } from '@rohitsengar001/ocr-scanner-angular';

export const appConfig: ApplicationConfig = {
  providers: [provideHttpClient(), provideOcr({ endpoint: '/api/ocr' })],
};
```

The endpoint comes from the [NestJS](nestjs.md#workflow-b-a-ready-made-endpoint) or [Next.js](nextjs.md) package. Requests use `HttpClient`, so your interceptors can add tokens. Set `withCredentials: true` to send cookies to another domain.

### In the browser

```ts
providers: [provideOcr({ local: { languages: ['en'] } })];
```

Images stay on the device. [Image clean-up](image-quality.md) is on by default. The browser loads the engine from the jsDelivr CDN unless you [host the files yourself](languages-and-offline.md#browsers). The engine loads with the first scan, so it does not slow down the start of your app.

Allow the CommonJS modules of the engine in `angular.json`, to avoid a build warning:

```json
"build": {
  "options": {
    "allowedCommonJsDependencies": ["tesseract.js", "regenerator-runtime/runtime"]
  }
}
```

## 2. Choose a workflow

### Workflow A: a file input

```ts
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

Picking another file cancels the scan before it.

### Workflow B: the service

Use the service for camera pictures, drag and drop, or several images:

```ts
import { inject } from '@angular/core';
import { OcrService } from '@rohitsengar001/ocr-scanner-angular';

private readonly ocr = inject(OcrService);

scan(image: Blob): void {
  this.ocr
    .documentTextDetection(image, { languageHints: ['en'] })
    .pipe(takeUntilDestroyed(this.destroyRef))
    .subscribe({
      next: (result) => this.text.set(result.fullTextAnnotation?.text ?? ''),
      error: (error: OcrError) => this.message.set(error.message),
    });
}
```

A scan starts when you subscribe, and stops when you unsubscribe.

### Workflow C: search as pictures arrive

Observables combine well. This reads only the latest picture:

```ts
readonly text$ = this.pictures$.pipe(
  switchMap((picture) =>
    this.ocr.textDetection(picture).pipe(catchError(() => EMPTY)),
  ),
  map((result) => result.fullTextAnnotation?.text ?? ''),
);
```

## Server-side rendering

The service creates its client on first use, so importing it is safe on the server. Scans start with a user action, which happens only in the browser.

## Test your code

Replace the service:

```ts
const result = { textAnnotations: [], fullTextAnnotation: null, lineAnnotations: [] };

TestBed.configureTestingModule({
  providers: [{ provide: OcrService, useValue: { documentTextDetection: () => of(result) } }],
});
```

## API

| Export                  | Purpose                                                                                         |
| ----------------------- | ----------------------------------------------------------------------------------------------- |
| `provideOcr(config)`    | `{ endpoint, withCredentials? }` or `{ local: options }` with [client options](core.md#options) |
| `OcrService`            | `textDetection`, `documentTextDetection`, `annotateImage`, `batchAnnotateImages`                |
| `OcrFileInputDirective` | See below                                                                                       |

Everything from `@rohitsengar001/ocr-scanner-core` is exported as well.

**`input[type=file][ocrFileInput]`**

| Member          | Kind   | Purpose                                             |
| --------------- | ------ | --------------------------------------------------- |
| `feature`       | input  | Default: `DOCUMENT_TEXT_DETECTION`                  |
| `languageHints` | input  | Languages of the image                              |
| `documents`     | input  | [Documents](documents.md) whose fields are returned |
| `scanned`       | output | The result                                          |
| `scanFailed`    | output | An `OcrError` with a [code](core.md#handle-errors)  |
| `scanning`      | signal | `true` while an image is read                       |
