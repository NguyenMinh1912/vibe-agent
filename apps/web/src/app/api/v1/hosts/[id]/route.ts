import {
  handler,
  noContent,
  ok,
  parseJson,
  parseParams,
  requireSession,
} from "@/lib/api";
import { IdSchema } from "@/lib/validations/common";
import { UpdateHostSchema } from "@/lib/validations/host-schema";
import {
  deleteHostForUser,
  getHostForUser,
  renameHost,
} from "@/server/hosts";

export const GET = handler<{ id: string }>(async (req, ctx) => {
  const session = await requireSession(req);
  const { id } = parseParams(await ctx.params, IdSchema);
  const host = await getHostForUser(session.user.id, id);
  return ok(host);
});

export const PATCH = handler<{ id: string }>(async (req, ctx) => {
  const session = await requireSession(req);
  const { id } = parseParams(await ctx.params, IdSchema);
  const patch = await parseJson(req, UpdateHostSchema);
  const host = await renameHost(session.user.id, id, patch);
  return ok(host);
});

export const DELETE = handler<{ id: string }>(async (req, ctx) => {
  const session = await requireSession(req);
  const { id } = parseParams(await ctx.params, IdSchema);
  await deleteHostForUser(session.user.id, id);
  return noContent();
});
