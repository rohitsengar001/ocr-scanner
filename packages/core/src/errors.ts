/** Error codes, a subset of `google.rpc.Code`. */
export type OcrErrorCode =
  | 'CANCELLED'
  | 'INVALID_ARGUMENT'
  | 'DEADLINE_EXCEEDED'
  | 'PERMISSION_DENIED'
  | 'RESOURCE_EXHAUSTED'
  | 'UNIMPLEMENTED'
  | 'INTERNAL'
  | 'UNAVAILABLE'
  | 'UNAUTHENTICATED';

const CODES: Record<OcrErrorCode, { rpc: number; http: number }> = {
  CANCELLED: { rpc: 1, http: 499 },
  INVALID_ARGUMENT: { rpc: 3, http: 400 },
  DEADLINE_EXCEEDED: { rpc: 4, http: 504 },
  PERMISSION_DENIED: { rpc: 7, http: 403 },
  RESOURCE_EXHAUSTED: { rpc: 8, http: 429 },
  UNIMPLEMENTED: { rpc: 12, http: 501 },
  INTERNAL: { rpc: 13, http: 500 },
  UNAVAILABLE: { rpc: 14, http: 503 },
  UNAUTHENTICATED: { rpc: 16, http: 401 },
};

// `Symbol.for` lets the ESM and CommonJS copies recognise each other's errors.
const BRAND = Symbol.for('@rohitsengar001/ocr-scanner-core/error');

/** The only error type thrown on purpose by this library. */
export class OcrError extends Error {
  override readonly name = 'OcrError';
  readonly code: OcrErrorCode;

  constructor(code: OcrErrorCode, message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.code = code;
    Object.defineProperty(this, BRAND, { value: true });
  }

  /** Numeric `google.rpc.Code`. */
  get rpcCode(): number {
    return CODES[this.code].rpc;
  }

  /** Matching HTTP status. */
  get httpStatus(): number {
    return CODES[this.code].http;
  }
}

/** Type guard that also works when two copies of the package are loaded. */
export function isOcrError(error: unknown): error is OcrError {
  return typeof error === 'object' && error !== null && BRAND in error;
}

/** Wraps unknown errors so that internal details stay in `cause`. */
export function toOcrError(error: unknown): OcrError {
  return isOcrError(error)
    ? error
    : new OcrError('INTERNAL', 'Text recognition failed.', { cause: error });
}

/** Finds the error code that belongs to a numeric `google.rpc.Code`. */
export function codeFromRpc(rpc: unknown): OcrErrorCode {
  const match = Object.entries(CODES).find(([, value]) => value.rpc === rpc);
  return (match?.[0] as OcrErrorCode | undefined) ?? 'INTERNAL';
}

/** Checks whether a value is one of the known error codes. */
export function isOcrErrorCode(value: unknown): value is OcrErrorCode {
  return typeof value === 'string' && Object.hasOwn(CODES, value);
}
