import "server-only";

import type { Actor } from "@/lib/api";

// MCP "content blocks" returned from a tool call. We only emit text blocks.
export type ToolContent = { type: "text"; text: string };

export type ToolResult = {
  content: ToolContent[];
  isError?: boolean;
};

export type ToolDefinition = {
  name: string;
  description: string;
  // JSON Schema for the tool's `arguments`. MCP clients feed this to the
  // model so it can produce well-typed calls.
  inputSchema: Record<string, unknown>;
  handler: (actor: Actor, args: unknown) => Promise<ToolResult>;
};

export type PublicTool = Omit<ToolDefinition, "handler">;
