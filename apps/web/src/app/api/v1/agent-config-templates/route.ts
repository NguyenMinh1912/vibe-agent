import {
  created,
  handler,
  ok,
  parseJson,
  requireSession,
} from "@/lib/api";
import { CreateAgentConfigTemplateSchema } from "@/lib/validations/agent-schema";
import {
  createAgentConfigTemplate,
  listAgentConfigTemplateService,
} from "@/server/agents";

export const GET = handler(async (req) => {
  await requireSession(req);
  const items = await listAgentConfigTemplateService();
  return ok(items);
});

export const POST = handler(async (req) => {
  await requireSession(req);
  const input = await parseJson(req, CreateAgentConfigTemplateSchema);
  const template = await createAgentConfigTemplate(input);
  return created(template);
});
