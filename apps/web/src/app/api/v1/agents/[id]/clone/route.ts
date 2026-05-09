import {
  created,
  handler,
  parseJson,
  parseParams,
  requireSession,
} from "@/lib/api";
import { CloneAgentSchema } from "@/lib/validations/agent-schema";
import { IdSchema } from "@/lib/validations/common";
import { cloneAgent } from "@/server/agents";

export const POST = handler<{ id: string }>(async (req, ctx) => {
  const session = await requireSession(req);
  const { id } = parseParams(await ctx.params, IdSchema);
  const input = await parseJson(req, CloneAgentSchema);
  const agent = await cloneAgent(id, input, session.user.id);
  return created(agent);
});
