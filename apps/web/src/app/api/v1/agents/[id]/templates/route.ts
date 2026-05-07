import {
  created,
  handler,
  ok,
  parseJson,
  parseParams,
  requireSession,
} from "@/lib/api";
import { IdSchema } from "@/lib/validations/common";
import { CreateAgentTemplateSchema } from "@/lib/validations/agent-schema";
import {
  createAgentTemplate,
  listAgentTemplates,
} from "@/server/agents";

export const GET = handler<{ id: string }>(async (req, ctx) => {
  await requireSession(req);
  const { id } = parseParams(await ctx.params, IdSchema);
  const templates = await listAgentTemplates(id);
  return ok(templates);
});

export const POST = handler<{ id: string }>(async (req, ctx) => {
  await requireSession(req);
  const { id } = parseParams(await ctx.params, IdSchema);
  const input = await parseJson(req, CreateAgentTemplateSchema);
  const template = await createAgentTemplate(id, input);
  return created(template);
});
