import type { NextRequest } from "next/server";
import type { ZodError, ZodType } from "zod";

import { ApiError } from "./errors";

function flatten(error: ZodError) {
  return error.issues.map((i) => ({
    path: i.path.join("."),
    message: i.message,
    code: i.code,
  }));
}

export async function parseJson<T>(
  req: NextRequest | Request,
  schema: ZodType<T>,
): Promise<T> {
  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    throw ApiError.badRequest("Request body must be valid JSON");
  }
  const result = schema.safeParse(raw);
  if (!result.success) {
    throw ApiError.unprocessable("Invalid request body", flatten(result.error));
  }
  return result.data;
}

export function parseQuery<T>(
  req: NextRequest | Request,
  schema: ZodType<T>,
): T {
  const url = new URL(req.url);
  const obj: Record<string, string | string[]> = {};
  for (const key of url.searchParams.keys()) {
    const all = url.searchParams.getAll(key);
    obj[key] = all.length > 1 ? all : all[0];
  }
  const result = schema.safeParse(obj);
  if (!result.success) {
    throw ApiError.badRequest("Invalid query parameters", flatten(result.error));
  }
  return result.data;
}

export function parseParams<T>(params: unknown, schema: ZodType<T>): T {
  const result = schema.safeParse(params);
  if (!result.success) {
    throw ApiError.badRequest("Invalid route parameters", flatten(result.error));
  }
  return result.data;
}
