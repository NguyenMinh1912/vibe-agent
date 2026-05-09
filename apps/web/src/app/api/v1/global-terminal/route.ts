import {
  created,
  handler,
  ok,
  parseJson,
  requireSession,
} from "@/lib/api";
import { CreateGlobalTerminalSchema } from "@/lib/validations/global-terminal-schema";
import { getHostClient } from "@/server/host";

export const GET = handler(async (req) => {
  const session = await requireSession(req);
  const items = await getHostClient().listGlobalTerminals(session.user.id);
  return ok(items);
});

export const POST = handler(async (req) => {
  const session = await requireSession(req);
  const input = await parseJson(req, CreateGlobalTerminalSchema);
  const term = await getHostClient().createGlobalTerminal(session.user.id, input);
  return created(term);
});
