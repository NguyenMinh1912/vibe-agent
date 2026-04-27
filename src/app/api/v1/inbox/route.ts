import { handler, ok, parseQuery, requireSession } from "@/lib/api";
import { ListInboxQuerySchema } from "@/lib/validations/issue-schema";
import { listInbox } from "@/server/issues";

export const GET = handler(async (req) => {
  await requireSession(req);
  const q = parseQuery(req, ListInboxQuerySchema);
  const items = await listInbox(q);
  return ok(items);
});
