import {
  handler,
  noContent,
  ok,
  parseJson,
  parseParams,
  requireSession,
} from "@/lib/api";
import { IdSchema } from "@/lib/validations/common";
import { UpdateAgentSchema } from "@/lib/validations/agent-schema";
import { deleteAgent, getAgentById, updateAgent } from "@/server/agents";

export const GET = handler<{ id: string }>(async (req, ctx) => {
  await requireSession(req);
  const { id } = parseParams(await ctx.params, IdSchema);
  const agent = await getAgentById(id);
  return ok(agent);
});

export const PATCH = handler<{ id: string }>(async (req, ctx) => {
  await requireSession(req);
  const { id } = parseParams(await ctx.params, IdSchema);
  const patch = await parseJson(req, UpdateAgentSchema);
  const agent = await updateAgent(id, patch);
  return ok(agent);
});

export const DELETE = handler<{ id: string }>(async (req, ctx) => {
  await requireSession(req);
  const { id } = parseParams(await ctx.params, IdSchema);
  await deleteAgent(id);
  return noContent();
});
