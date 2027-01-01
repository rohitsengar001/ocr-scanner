import { toOcrError, type OcrErrorCode } from './errors';

export { parseBatchAnnotateRequest } from './wire';

/** Error body with the same shape as Google's REST APIs. */
export interface ErrorBody {
  error: { code: number; message: string; status: OcrErrorCode };
}

/** Maps any error to an HTTP response without revealing internal details. */
export function toErrorResponse(error: unknown): { status: number; body: ErrorBody } {
  const { httpStatus, message, code } = toOcrError(error);
  return {
    status: httpStatus,
    body: { error: { code: httpStatus, message, status: code } },
  };
}
