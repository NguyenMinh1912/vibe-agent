import {
  handler,
  noContent,
  ok,
  parseJson,
  parseParams,
  requireSession,
} from "@/lib/api";
import { IdSchema } from "@/lib/validations/common";
import {
  McpInstallSchema,
  type AgentDTO,
} from "@/lib/validations/agent-schema";
import {
  getAgentById,
  installAgentMcp,
  uninstallAgentMcp,
  updateAgentMcpTools,
} from "@/server/agents";

// Install MCP for an agent (or rotate the token if already installed).
// Returns the refreshed agent DTO; the plaintext bearer token is never
// in the response — the launcher reads it from the DB at session-start.
export const POST = handler<{ id: string }>(async (req, ctx) => {
  const session = await requireSession(req);
  const { id } = parseParams(await ctx.params, IdSchema);
  const { allowedTools } = await parseJson(req, McpInstallSchema);

  const agent = await getAgentById(id);
  await installAgentMcp(id, session.user.id, agent.name, allowedTools);
  const refreshed: AgentDTO = await getAgentById(id);
  return ok(refreshed);
});

// Update the allowlist without rotating the token. Existing
// .mcp.json files the launcher already rendered keep working.
export const PATCH = handler<{ id: string }>(async (req, ctx) => {
  await requireSession(req);
  const { id } = parseParams(await ctx.params, IdSchema);
  const { allowedTools } = await parseJson(req, McpInstallSchema);
  await updateAgentMcpTools(id, allowedTools);
  const refreshed = await getAgentById(id);
  return ok(refreshed);
});

export const DELETE = handler<{ id: string }>(async (req, ctx) => {
  await requireSession(req);
  const { id } = parseParams(await ctx.params, IdSchema);
  await uninstallAgentMcp(id);
  return noContent();
});
