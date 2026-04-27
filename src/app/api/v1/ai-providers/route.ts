import {
  created,
  handler,
  ok,
  parseJson,
  parseQuery,
  requireSession,
} from "@/lib/api";
import {
  CreateAiProviderSchema,
  ListAiProvidersQuerySchema,
} from "@/lib/validations/ai-provider-schema";
import { createAiProvider, listAiProviders } from "@/server/ai-providers";

export const GET = handler(async (req) => {
  await requireSession(req);
  const q = parseQuery(req, ListAiProvidersQuerySchema);
  const { items, total, page, pageSize } = await listAiProviders(q);
  return ok(items, { meta: { page, pageSize, total } });
});

export const POST = handler(async (req) => {
  await requireSession(req);
  const input = await parseJson(req, CreateAiProviderSchema);
  const provider = await createAiProvider(input);
  return created(provider);
});
