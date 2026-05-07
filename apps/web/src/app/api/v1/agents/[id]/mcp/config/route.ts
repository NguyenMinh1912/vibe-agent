import { handler, ok, parseParams, requireSession } from "@/lib/api";
import { IdSchema } from "@/lib/validations/common";
import { getRenderedAgentMcpConfig } from "@/server/agents";

// Returns the agent's mcp.json with the plaintext bearer token in
// place. Used by the detail drawer's copy-to-clipboard action so a
// user can paste a drop-in config elsewhere. Errors with UNPROCESSABLE
// when the agent has no MCP installed.
export const GET = handler<{ id: string }>(async (req, ctx) => {
  await requireSession(req);
  const { id } = parseParams(await ctx.params, IdSchema);
  const config = await getRenderedAgentMcpConfig(id);
  return ok(config);
});
