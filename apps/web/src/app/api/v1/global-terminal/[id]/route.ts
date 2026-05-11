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
import { getHostClientForUser, withHostClient } from "@/server/host";

export const PATCH = handler<{ id: string }>(async (req, ctx) => {
  const session = await requireSession(req);
  const { id } = parseParams(await ctx.params, GlobalTerminalIdParamsSchema);
  const body = await parseJson(req, UpdateGlobalTerminalSchema);
  const host = await getHostClientForUser(session.user.id);
  const term = await withHostClient(host, () =>
    host.renameGlobalTerminal(id, session.user.id, body.title),
  );
  return ok(term);
});

export const DELETE = handler<{ id: string }>(async (req, ctx) => {
  const session = await requireSession(req);
  const { id } = parseParams(await ctx.params, GlobalTerminalIdParamsSchema);
  const host = await getHostClientForUser(session.user.id);
  await withHostClient(host, () =>
    host.deleteGlobalTerminal(id, session.user.id),
  );
  return noContent();
});
