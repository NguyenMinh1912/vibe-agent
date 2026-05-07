import {
  created,
  handler,
  ok,
  parseJson,
  parseQuery,
  requireSession,
} from "@/lib/api";
import {
  CreateAgentSchema,
  ListAgentsQuerySchema,
} from "@/lib/validations/agent-schema";
import { createAgent, listAgents } from "@/server/agents";

export const GET = handler(async (req) => {
  await requireSession(req);
  const q = parseQuery(req, ListAgentsQuerySchema);
  const { items, total, page, pageSize } = await listAgents(q);
  return ok(items, { meta: { page, pageSize, total } });
});

export const POST = handler(async (req) => {
  const session = await requireSession(req);
  const input = await parseJson(req, CreateAgentSchema);
  const agent = await createAgent(input, session.user.id);
  return created(agent);
});
