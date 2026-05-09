import { handler, ok, requireSession } from "@/lib/api";
import { listAvailableMcpTools } from "@/server/agents";

// Catalog of MCP tools the agent allowlist picker shows. Auth-gated so
// the catalog isn't exposed publicly. Description text is identical to
// what the MCP server advertises to clients.
export const GET = handler(async (req) => {
  await requireSession(req);
  return ok(listAvailableMcpTools());
});
