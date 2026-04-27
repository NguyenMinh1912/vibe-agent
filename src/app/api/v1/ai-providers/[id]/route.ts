import {
  handler,
  noContent,
  ok,
  parseJson,
  parseParams,
  requireSession,
} from "@/lib/api";
import { IdSchema } from "@/lib/validations/common";
import { UpdateAiProviderSchema } from "@/lib/validations/ai-provider-schema";
import {
  deleteAiProvider,
  getAiProviderById,
  updateAiProvider,
} from "@/server/ai-providers";

export const GET = handler<{ id: string }>(async (req, ctx) => {
  await requireSession(req);
  const { id } = parseParams(await ctx.params, IdSchema);
  const provider = await getAiProviderById(id);
  return ok(provider);
});

export const PATCH = handler<{ id: string }>(async (req, ctx) => {
  await requireSession(req);
  const { id } = parseParams(await ctx.params, IdSchema);
  const patch = await parseJson(req, UpdateAiProviderSchema);
  const provider = await updateAiProvider(id, patch);
  return ok(provider);
});

export const DELETE = handler<{ id: string }>(async (req, ctx) => {
  await requireSession(req);
  const { id } = parseParams(await ctx.params, IdSchema);
  await deleteAiProvider(id);
  return noContent();
});
