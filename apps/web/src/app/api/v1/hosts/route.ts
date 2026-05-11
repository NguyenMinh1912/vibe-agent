import {
  created,
  handler,
  ok,
  parseJson,
  requireSession,
} from "@/lib/api";
import { CreateHostSchema } from "@/lib/validations/host-schema";
import { createHostForUser, listHostsForUser } from "@/server/hosts";

export const GET = handler(async (req) => {
  const session = await requireSession(req);
  const items = await listHostsForUser(session.user.id);
  return ok(items);
});

export const POST = handler(async (req) => {
  const session = await requireSession(req);
  const input = await parseJson(req, CreateHostSchema);
  const result = await createHostForUser(session.user.id, input);
  return created(result);
});
