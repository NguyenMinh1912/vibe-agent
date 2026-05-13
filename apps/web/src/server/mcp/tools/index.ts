import "server-only";

import type { Actor } from "@/lib/api";
import { isApiError } from "@/lib/api";

import { RpcError, RpcErrorCode } from "../protocol";
import { agentsTools } from "./agents.tools";
import { ciCdTools } from "./ci-cd.tools";
import { commentsTools } from "./comments.tools";
import { documentsTools } from "./documents.tools";
import { textResult } from "./helpers";
import { issuesTools } from "./issues.tools";
import { projectsTools } from "./projects.tools";
import { sessionTools } from "./session.tools";
import type { PublicTool, ToolDefinition, ToolResult } from "./types";

export type { PublicTool, ToolContent, ToolDefinition, ToolResult } from "./types";

// Order matches the legacy registration order — the catalog drives the
// agent allowlist UI, so we keep it stable across the refactor.
export const TOOLS: ReadonlyArray<ToolDefinition> = [
  ...projectsTools,
  ...issuesTools,
  ...commentsTools,
  ...documentsTools,
  ...agentsTools,
  ...sessionTools,
  ...ciCdTools,
];

const TOOLS_BY_NAME = new Map(TOOLS.map((t) => [t.name, t]));

// Returns the visible tool catalog, optionally filtered to an agent's
// allowlist. Pass `actor` so agent-bound API keys see only the tools
// they were granted; user-bound keys see everything.
export function listTools(actor?: Actor): PublicTool[] {
  const allowed = actor?.agent?.allowedTools;
  const source = allowed
    ? TOOLS.filter((t) => allowed.includes(t.name))
    : TOOLS;
  return source.map(({ name, description, inputSchema }) => ({
    name,
    description,
    inputSchema,
  }));
}

// Run a tool by name. Domain errors (NOT_FOUND, validation failures from the
// service layer) are surfaced via `isError: true` so the model can recover
// without the JSON-RPC call itself "failing".
export async function callTool(
  actor: Actor,
  name: string,
  args: unknown,
): Promise<ToolResult> {
  const tool = TOOLS_BY_NAME.get(name);
  if (!tool) {
    throw new RpcError(
      RpcErrorCode.METHOD_NOT_FOUND,
      `Unknown tool: ${name}`,
    );
  }
  // Agent-bound keys may only invoke their allowlisted tools. Surface
  // the rejection as METHOD_NOT_FOUND so the model treats the tool as
  // simply unavailable rather than trying to retry with different args.
  const allowed = actor.agent?.allowedTools;
  if (allowed && !allowed.includes(name)) {
    throw new RpcError(
      RpcErrorCode.METHOD_NOT_FOUND,
      `Tool not available for this agent: ${name}`,
    );
  }
  try {
    return await tool.handler(actor, args);
  } catch (err) {
    if (err instanceof RpcError) throw err;
    if (isApiError(err)) {
      return textResult(`${err.code}: ${err.message}`, { isError: true });
    }
    const message = err instanceof Error ? err.message : "Unknown tool error";
    return textResult(message, { isError: true });
  }
}
