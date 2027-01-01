import type { Socket } from 'node:net';

import {
  Body,
  Controller,
  HttpCode,
  Inject,
  Post,
  Req,
  UseGuards,
  UseInterceptors,
  type CanActivate,
  type Type,
} from '@nestjs/common';
import type { BatchAnnotateImagesResponse } from '@rohitsengar001/ocr-scanner-core';
import { parseBatchAnnotateRequest } from '@rohitsengar001/ocr-scanner-core/http';

import { OcrErrorInterceptor } from './ocr-error.interceptor';
import { OcrService } from './ocr.service';

export interface OcrControllerOptions {
  /** Route of the endpoint. Default: `ocr`. */
  path?: string;
  /**
   * Guards that protect the endpoint. Required, because recognition is costly
   * and an open endpoint invites abuse. Pass `[]` to make it public on purpose.
   */
  guards: readonly (Type<CanActivate> | CanActivate)[];
}

/** Contract of controllers made by `createOcrController`. */
export interface OcrControllerContract {
  annotate(body: unknown, request: { socket: Socket }): Promise<BatchAnnotateImagesResponse>;
}

/**
 * Creates a controller with a `POST` route that accepts the same JSON as
 * Google Vision's `images:annotate` method.
 *
 * @example
 * @Module({
 *   imports: [OcrModule.forRoot()],
 *   controllers: [createOcrController({ guards: [AuthGuard] })],
 * })
 * export class AppModule {}
 */
export function createOcrController(options: OcrControllerOptions): Type<OcrControllerContract> {
  @Controller(options.path ?? 'ocr')
  @UseGuards(...options.guards)
  @UseInterceptors(OcrErrorInterceptor)
  class OcrController implements OcrControllerContract {
    constructor(@Inject(OcrService) private readonly ocr: OcrService) {}

    @Post()
    @HttpCode(200)
    async annotate(
      @Body() body: unknown,
      @Req() { socket }: { socket: Socket },
    ): Promise<BatchAnnotateImagesResponse> {
      // Stop working on images that nobody is waiting for any more.
      const disconnected = new AbortController();
      const abort = (): void => disconnected.abort();
      socket.once('close', abort);
      try {
        return await this.ocr.batchAnnotateImages(parseBatchAnnotateRequest(body), {
          signal: disconnected.signal,
        });
      } finally {
        socket.off('close', abort);
      }
    }
  }
  return OcrController;
}
