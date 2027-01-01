import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Injectable, Injector, inject, type OnDestroy } from '@angular/core';
import {
  createRemoteOcrClient,
  isOcrError,
  OcrError,
  parseErrorResponse,
  type AnnotateImageRequest,
  type AnnotateImageResponse,
  type BatchAnnotateImagesRequest,
  type BatchAnnotateImagesResponse,
  type ImageContent,
  type ImageContext,
  type OcrClient,
  type OcrTransport,
} from '@rohitsengar001/ocr-scanner-core';
import { Observable, firstValueFrom, fromEvent, takeUntil } from 'rxjs';

import { OCR_CONFIG, type LocalOcrConfig, type RemoteOcrConfig } from './ocr.config';

/**
 * Recognises text in images. Nothing happens until you subscribe, and
 * unsubscribing cancels the scan. Failures arrive as an `OcrError`.
 */
@Injectable({ providedIn: 'root' })
export class OcrService implements OnDestroy {
  private readonly config = inject(OCR_CONFIG);
  private readonly injector = inject(Injector);
  private remote: OcrClient | undefined;
  private local: Promise<OcrClient> | undefined;

  /** Finds sparse text, such as signs or labels in a photo. */
  textDetection(image: ImageContent, context?: ImageContext): Observable<AnnotateImageResponse> {
    return this.run((client, signal) => client.textDetection(image, { ...context, signal }));
  }

  /** Reads dense text, such as a scanned page or a receipt. */
  documentTextDetection(
    image: ImageContent,
    context?: ImageContext,
  ): Observable<AnnotateImageResponse> {
    return this.run((client, signal) =>
      client.documentTextDetection(image, { ...context, signal }),
    );
  }

  /** Processes one image. */
  annotateImage(request: AnnotateImageRequest): Observable<AnnotateImageResponse> {
    return this.run((client, signal) => client.annotateImage(request, { signal }));
  }

  /** Processes several images and reports failures per image. */
  batchAnnotateImages(
    request: BatchAnnotateImagesRequest,
  ): Observable<BatchAnnotateImagesResponse> {
    return this.run((client, signal) => client.batchAnnotateImages(request, { signal }));
  }

  ngOnDestroy(): void {
    void this.remote?.close();
    this.local?.then(
      (client) => client.close(),
      () => undefined,
    );
  }

  private run<T>(task: (client: OcrClient, signal: AbortSignal) => Promise<T>): Observable<T> {
    return new Observable<T>((subscriber) => {
      const controller = new AbortController();
      this.start(task, controller.signal).then(
        (value) => {
          subscriber.next(value);
          subscriber.complete();
        },
        (error: unknown) => {
          // Cancelling is not a failure: nobody listens any more.
          if (!controller.signal.aborted) subscriber.error(error);
        },
      );
      return () => controller.abort();
    });
  }

  private start<T>(
    task: (client: OcrClient, signal: AbortSignal) => Promise<T>,
    signal: AbortSignal,
  ): Promise<T> {
    if ('local' in this.config) {
      this.local ??= this.loadLocalClient(this.config);
      return this.local.then((client) => {
        signal.throwIfAborted();
        return task(client, signal);
      });
    }
    this.remote ??= createRemoteOcrClient({ transport: this.createTransport(this.config) });
    return task(this.remote, signal);
  }

  /** Loads the engine with the first scan, so that it does not slow down the start of the app. */
  private async loadLocalClient({ local }: LocalOcrConfig): Promise<OcrClient> {
    try {
      const { createOcrClient } = await import('@rohitsengar001/ocr-scanner-core/local');
      return createOcrClient(local);
    } catch (cause) {
      // The next scan tries again, for example after a lost connection.
      this.local = undefined;
      if (isOcrError(cause)) throw cause;
      throw new OcrError('UNAVAILABLE', 'The OCR engine could not be loaded.', { cause });
    }
  }

  /** Uses `HttpClient`, so that the interceptors of the application apply. */
  private createTransport({ endpoint, withCredentials = false }: RemoteOcrConfig): OcrTransport {
    const http = this.injector.get(HttpClient);
    return async (body, signal) => {
      const request = http.post<unknown>(endpoint, body, { withCredentials });
      try {
        return await firstValueFrom(
          signal ? request.pipe(takeUntil(fromEvent(signal, 'abort'))) : request,
        );
      } catch (error) {
        if (error instanceof HttpErrorResponse) throw parseErrorResponse(error.status, error.error);
        throw error;
      }
    };
  }
}
