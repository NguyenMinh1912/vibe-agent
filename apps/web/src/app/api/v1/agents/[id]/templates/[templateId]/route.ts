import {
  handler,
  noContent,
  ok,
  parseJson,
  parseParams,
  requireSession,
} from "@/lib/api";
import { z } from "zod";
import { UpdateAgentTemplateSchema } from "@/lib/validations/agent-schema";
import {
  deleteAgentTemplateById,
  updateAgentTemplateById,
} from "@/server/agents";

const ParamsSchema = z.object({ id: z.string().uuid(), templateId: z.string().uuid() });

export const PATCH = handler<{ id: string; templateId: string }>(
  async (req, ctx) => {
    await requireSession(req);
    const { id, templateId } = parseParams(await ctx.params, ParamsSchema);
    const input = await parseJson(req, UpdateAgentTemplateSchema);
    const template = await updateAgentTemplateById(id, templateId, input);
    return ok(template);
  },
);

export const DELETE = handler<{ id: string; templateId: string }>(
  async (req, ctx) => {
    await requireSession(req);
    const { id, templateId } = parseParams(await ctx.params, ParamsSchema);
    await deleteAgentTemplateById(id, templateId);
    return noContent();
  },
);
