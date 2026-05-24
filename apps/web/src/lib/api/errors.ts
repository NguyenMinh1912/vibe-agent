export const ErrorCode = {
  BAD_REQUEST: "BAD_REQUEST",
  UNAUTHORIZED: "UNAUTHORIZED",
  FORBIDDEN: "FORBIDDEN",
  NOT_FOUND: "NOT_FOUND",
  CONFLICT: "CONFLICT",
  UNPROCESSABLE: "UNPROCESSABLE",
  RATE_LIMITED: "RATE_LIMITED",
  INTERNAL: "INTERNAL",
} as const;

export type ErrorCode = (typeof ErrorCode)[keyof typeof ErrorCode];

const STATUS_BY_CODE: Record<ErrorCode, number> = {
  BAD_REQUEST: 400,
  UNAUTHORIZED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  CONFLICT: 409,
  UNPROCESSABLE: 422,
  RATE_LIMITED: 429,
  INTERNAL: 500,
};

export type ApiErrorOptions = {
  /** Underlying error that triggered this one — preserved for server-side logging. */
  cause?: unknown;
};

export class ApiError extends Error {
  readonly code: ErrorCode;
  readonly status: number;
  readonly details?: unknown;

  constructor(
    code: ErrorCode,
    message: string,
    details?: unknown,
    options: ApiErrorOptions = {},
  ) {
    super(
      message,
      options.cause !== undefined ? { cause: options.cause } : undefined,
    );
    this.name = "ApiError";
    this.code = code;
    this.status = STATUS_BY_CODE[code];
    this.details = details;
  }

  static badRequest(
    message = "Bad request",
    details?: unknown,
    options?: ApiErrorOptions,
  ) {
    return new ApiError(ErrorCode.BAD_REQUEST, message, details, options);
  }
  static unauthorized(message = "Unauthorized", options?: ApiErrorOptions) {
    return new ApiError(ErrorCode.UNAUTHORIZED, message, undefined, options);
  }
  static forbidden(message = "Forbidden", options?: ApiErrorOptions) {
    return new ApiError(ErrorCode.FORBIDDEN, message, undefined, options);
  }
  static notFound(message = "Not found", options?: ApiErrorOptions) {
    return new ApiError(ErrorCode.NOT_FOUND, message, undefined, options);
  }
  static conflict(message = "Conflict", options?: ApiErrorOptions) {
    return new ApiError(ErrorCode.CONFLICT, message, undefined, options);
  }
  static unprocessable(
    message = "Validation failed",
    details?: unknown,
    options?: ApiErrorOptions,
  ) {
    return new ApiError(ErrorCode.UNPROCESSABLE, message, details, options);
  }
  static rateLimited(
    message = "Too many requests",
    options?: ApiErrorOptions,
  ) {
    return new ApiError(ErrorCode.RATE_LIMITED, message, undefined, options);
  }
  static internal(
    message = "Internal server error",
    options?: ApiErrorOptions,
  ) {
    return new ApiError(ErrorCode.INTERNAL, message, undefined, options);
  }
}

export function isApiError(e: unknown): e is ApiError {
  return e instanceof ApiError;
}
