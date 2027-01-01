import { Inject, Injectable, Logger, type OnModuleDestroy } from '@nestjs/common';
import {
  createOcrClient,
  type AnnotateImageRequest,
  type AnnotateImageResponse,
  type BatchAnnotateImagesRequest,
  type BatchAnnotateImagesResponse,
  type CallOptions,
  type DetectionOptions,
  type ImageContent,
  type OcrClient,
  type OcrError,
} from '@rohitsengar001/ocr-scanner-core';

import { OCR_MODULE_OPTIONS, type OcrModuleOptions } from './ocr.options';

/** Recognises text in images. Stops its workers when the application closes. */
@Injectable()
export class OcrService implements OcrClient, OnModuleDestroy {
  private readonly logger = new Logger(OcrService.name);
  private readonly client: OcrClient;

  constructor(@Inject(OCR_MODULE_OPTIONS) options: OcrModuleOptions) {
    this.client = createOcrClient({
      onError: (error) => this.logServerError(error),
      ...options,
    });
  }

  textDetection(image: ImageContent, options?: DetectionOptions): Promise<AnnotateImageResponse> {
    return this.client.textDetection(image, options);
  }

  documentTextDetection(
    image: ImageContent,
    options?: DetectionOptions,
  ): Promise<AnnotateImageResponse> {
    return this.client.documentTextDetection(image, options);
  }

  annotateImage(
    request: AnnotateImageRequest,
    options?: CallOptions,
  ): Promise<AnnotateImageResponse> {
    return this.client.annotateImage(request, options);
  }

  batchAnnotateImages(
    request: BatchAnnotateImagesRequest,
    options?: CallOptions,
  ): Promise<BatchAnnotateImagesResponse> {
    return this.client.batchAnnotateImages(request, options);
  }

  close(): Promise<void> {
    return this.client.close();
  }

  onModuleDestroy(): Promise<void> {
    return this.close();
  }

  /** Mistakes made by callers are not logged, so they cannot flood the log. */
  private logServerError(error: OcrError): void {
    if (error.code !== 'INTERNAL' && error.code !== 'UNAVAILABLE') return;
    const { cause } = error;
    this.logger.error(error.message, cause instanceof Error ? cause.stack : cause);
  }
}
