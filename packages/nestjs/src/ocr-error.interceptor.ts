import {
  HttpException,
  Injectable,
  type CallHandler,
  type ExecutionContext,
  type NestInterceptor,
} from '@nestjs/common';
import { isOcrError } from '@rohitsengar001/ocr-scanner-core';
import { toErrorResponse } from '@rohitsengar001/ocr-scanner-core/http';
import { catchError, throwError, type Observable } from 'rxjs';

/**
 * Turns an `OcrError` into an `HttpException` with the matching status. Other
 * errors pass through unchanged. Works with Express and Fastify.
 */
@Injectable()
export class OcrErrorInterceptor implements NestInterceptor {
  intercept(_context: ExecutionContext, next: CallHandler): Observable<unknown> {
    return next.handle().pipe(
      catchError((error: unknown) => {
        if (!isOcrError(error)) return throwError(() => error);
        const { status, body } = toErrorResponse(error);
        return throwError(() => new HttpException(body, status, { cause: error }));
      }),
    );
  }
}
