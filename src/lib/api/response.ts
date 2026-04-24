import { NextResponse } from "next/server";

import type { ApiMeta, ApiResponse } from "@/types/api.types";

import { ApiError, ErrorCode, isApiError } from "./errors";

export function ok<T>(
  data: T,
  init?: { status?: number; meta?: ApiMeta; headers?: HeadersInit },
): NextResponse<ApiResponse<T>> {
  return NextResponse.json<ApiResponse<T>>(
    { ok: true, data, ...(init?.meta ? { meta: init.meta } : {}) },
    { status: init?.status ?? 200, headers: init?.headers },
  );
}

export function created<T>(
  data: T,
  init?: { headers?: HeadersInit },
): NextResponse<ApiResponse<T>> {
  return ok(data, { status: 201, headers: init?.headers });
}

export function noContent(): NextResponse {
  return new NextResponse(null, { status: 204 });
}

export function fail(
  error: ApiError | Error | unknown,
): NextResponse<ApiResponse<never>> {
  if (isApiError(error)) {
    return NextResponse.json<ApiResponse<never>>(
      {
        ok: false,
        error: {
          code: error.code,
          message: error.message,
          ...(error.details !== undefined ? { details: error.details } : {}),
        },
      },
      { status: error.status },
    );
  }

  if (process.env.NODE_ENV !== "production") {
    console.error("[api] unhandled error", error);
  }

  const message =
    error instanceof Error ? error.message : "Internal server error";
  return NextResponse.json<ApiResponse<never>>(
    { ok: false, error: { code: ErrorCode.INTERNAL, message } },
    { status: 500 },
  );
}
