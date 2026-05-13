import "server-only";

import { z } from "zod";

import { RpcError, RpcErrorCode } from "../protocol";
import type { ToolResult } from "./types";

export function textResult(
  text: string,
  opts?: { isError?: boolean },
): ToolResult {
  return {
    content: [{ type: "text", text }],
    ...(opts?.isError ? { isError: true } : {}),
  };
}

export function parseArgs<T>(
  toolName: string,
  schema: z.ZodType<T>,
  raw: unknown,
): T {
  const result = schema.safeParse(raw);
  if (!result.success) {
    throw new RpcError(
      RpcErrorCode.INVALID_PARAMS,
      `Invalid arguments for ${toolName}`,
      result.error.issues,
    );
  }
  return result.data;
}
