import { handler, ok, requireSession } from "@/lib/api";
import { listMcpServerCatalog } from "@/server/mcp-servers";

export const GET = handler(async (req) => {
  const session = await requireSession(req);
  const items = await listMcpServerCatalog(session.user.id);
  return ok(items);
});
