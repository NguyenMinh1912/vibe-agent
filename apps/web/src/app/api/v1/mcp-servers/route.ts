import {
  created,
  handler,
  ok,
  parseJson,
  parseQuery,
  requireSession,
} from "@/lib/api";
import {
  CreateMcpServerSchema,
  ListMcpServersQuerySchema,
} from "@/lib/validations/mcp-server-schema";
import { createMcpServer, listMcpServers } from "@/server/mcp-servers";

export const GET = handler(async (req) => {
  await requireSession(req);
  const q = parseQuery(req, ListMcpServersQuerySchema);
  const { items, total, page, pageSize } = await listMcpServers(q);
  return ok(items, { meta: { page, pageSize, total } });
});

export const POST = handler(async (req) => {
  const session = await requireSession(req);
  const input = await parseJson(req, CreateMcpServerSchema);
  const server = await createMcpServer(input, session.user.id);
  return created(server);
});
