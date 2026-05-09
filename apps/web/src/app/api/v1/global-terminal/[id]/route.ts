import {
  handler,
  noContent,
  ok,
  parseJson,
  parseParams,
  requireSession,
} from "@/lib/api";
import {
  GlobalTerminalIdParamsSchema,
  UpdateGlobalTerminalSchema,
} from "@/lib/validations/global-terminal-schema";
import { getHostClient } from "@/server/host";

export const PATCH = handler<{ id: string }>(async (req, ctx) => {
  const session = await requireSession(req);
  const { id } = parseParams(await ctx.params, GlobalTerminalIdParamsSchema);
  const body = await parseJson(req, UpdateGlobalTerminalSchema);
  const term = await getHostClient().renameGlobalTerminal(
    id,
    session.user.id,
    body.title,
  );
  return ok(term);
});

export const DELETE = handler<{ id: string }>(async (req, ctx) => {
  const session = await requireSession(req);
  const { id } = parseParams(await ctx.params, GlobalTerminalIdParamsSchema);
  await getHostClient().deleteGlobalTerminal(id, session.user.id);
  return noContent();
});
