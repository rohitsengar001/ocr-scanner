import { DestroyRef, Directive, inject, input, output, signal } from '@angular/core';
import type {
  AnnotateImageResponse,
  DocumentType,
  FeatureType,
  OcrError,
} from '@rohitsengar001/ocr-scanner-core';
import type { Subscription } from 'rxjs';

import { OcrService } from './ocr.service';

/**
 * Scans the image that is picked in a file input.
 *
 * @example
 * <input type="file" accept="image/*" ocrFileInput #ocr="ocrFileInput"
 *        (scanned)="text = $event.fullTextAnnotation?.text"
 *        (scanFailed)="message = $event.message" />
 * @if (ocr.scanning()) { <p>Reading…</p> }
 */
@Directive({
  selector: 'input[type=file][ocrFileInput]',
  exportAs: 'ocrFileInput',
  host: { '(change)': 'scan($event)' },
})
export class OcrFileInputDirective {
  readonly feature = input<FeatureType>('DOCUMENT_TEXT_DETECTION');
  readonly languageHints = input<readonly string[]>([]);
  /** Documents whose fields are returned as `document`. Default: the configured ones. */
  readonly documents = input<readonly DocumentType[]>();

  readonly scanned = output<AnnotateImageResponse>();
  readonly scanFailed = output<OcrError>();

  private readonly ocr = inject(OcrService);
  private readonly isScanning = signal(false);
  private running: Subscription | undefined;

  /** True while an image is being read. */
  readonly scanning = this.isScanning.asReadonly();

  constructor() {
    inject(DestroyRef).onDestroy(() => this.running?.unsubscribe());
  }

  protected scan(event: Event): void {
    const file = (event.target as HTMLInputElement).files?.[0];
    this.running?.unsubscribe();
    this.isScanning.set(file !== undefined);
    if (!file) return;

    const documents = this.documents();
    this.running = this.ocr
      .annotateImage({
        image: { content: file },
        features: [{ type: this.feature() }],
        imageContext: { languageHints: this.languageHints(), ...(documents && { documents }) },
      })
      .subscribe({
        next: (response) => {
          this.isScanning.set(false);
          this.scanned.emit(response);
        },
        error: (error: OcrError) => {
          this.isScanning.set(false);
          this.scanFailed.emit(error);
        },
      });
  }
}
