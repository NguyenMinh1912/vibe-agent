import {
  handler,
  noContent,
  ok,
  parseJson,
  parseParams,
  requireSession,
} from "@/lib/api";
import { IdSchema } from "@/lib/validations/common";
import { UpdateMcpServerSchema } from "@/lib/validations/mcp-server-schema";
import {
  deleteMcpServerById,
  getMcpServerById,
  updateMcpServerById,
} from "@/server/mcp-servers";

export const GET = handler<{ id: string }>(async (req, ctx) => {
  await requireSession(req);
  const { id } = parseParams(await ctx.params, IdSchema);
  const server = await getMcpServerById(id);
  return ok(server);
});

export const PATCH = handler<{ id: string }>(async (req, ctx) => {
  await requireSession(req);
  const { id } = parseParams(await ctx.params, IdSchema);
  const patch = await parseJson(req, UpdateMcpServerSchema);
  const server = await updateMcpServerById(id, patch);
  return ok(server);
});

export const DELETE = handler<{ id: string }>(async (req, ctx) => {
  await requireSession(req);
  const { id } = parseParams(await ctx.params, IdSchema);
  await deleteMcpServerById(id);
  return noContent();
});
