import {
  handler,
  noContent,
  ok,
  parseJson,
  parseParams,
  requireSession,
} from "@/lib/api";
import { IdSchema } from "@/lib/validations/common";
import { UpdateAgentConfigTemplateSchema } from "@/lib/validations/agent-schema";
import {
  deleteAgentConfigTemplateById,
  getAgentConfigTemplateById,
  updateAgentConfigTemplateById,
} from "@/server/agents";

export const GET = handler<{ id: string }>(async (req, ctx) => {
  await requireSession(req);
  const { id } = parseParams(await ctx.params, IdSchema);
  const template = await getAgentConfigTemplateById(id);
  return ok(template);
});

export const PATCH = handler<{ id: string }>(async (req, ctx) => {
  await requireSession(req);
  const { id } = parseParams(await ctx.params, IdSchema);
  const patch = await parseJson(req, UpdateAgentConfigTemplateSchema);
  const template = await updateAgentConfigTemplateById(id, patch);
  return ok(template);
});

export const DELETE = handler<{ id: string }>(async (req, ctx) => {
  await requireSession(req);
  const { id } = parseParams(await ctx.params, IdSchema);
  await deleteAgentConfigTemplateById(id);
  return noContent();
});
