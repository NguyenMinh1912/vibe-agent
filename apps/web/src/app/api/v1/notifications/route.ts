import { handler, ok, parseQuery, requireSession } from "@/lib/api";
import { ListNotificationsQuerySchema } from "@/lib/validations/notification-schema";
import { listNotificationsForUser } from "@/server/notifications";

export const GET = handler(async (req) => {
  const session = await requireSession(req);
  const q = parseQuery(req, ListNotificationsQuerySchema);
  const { items, nextCursor } = await listNotificationsForUser(
    session.user.id,
    q,
  );
  return ok(items, { meta: { nextCursor } });
});
