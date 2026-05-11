import {
  created,
  handler,
  ok,
  parseJson,
  requireSession,
} from "@/lib/api";
import { CreateGlobalTerminalSchema } from "@/lib/validations/global-terminal-schema";
import { getHostClientForUser, withHostClient } from "@/server/host";

export const GET = handler(async (req) => {
  const session = await requireSession(req);
  const host = await getHostClientForUser(session.user.id);
  const items = await withHostClient(host, () =>
    host.listGlobalTerminals(session.user.id),
  );
  return ok(items);
});

export const POST = handler(async (req) => {
  const session = await requireSession(req);
  const input = await parseJson(req, CreateGlobalTerminalSchema);
  const host = await getHostClientForUser(session.user.id);
  const term = await withHostClient(host, () =>
    host.createGlobalTerminal(session.user.id, input),
  );
  return created(term);
});
