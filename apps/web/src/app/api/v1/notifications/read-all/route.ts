import { handler, ok, requireSession } from "@/lib/api";
import { markAllNotificationsRead } from "@/server/notifications";

export const POST = handler(async (req) => {
  const session = await requireSession(req);
  const data = await markAllNotificationsRead(session.user.id);
  return ok(data);
});
