import { handler, ok, requireSession } from "@/lib/api";
import { getUnreadCount } from "@/server/notifications";

export const GET = handler(async (req) => {
  const session = await requireSession(req);
  const data = await getUnreadCount(session.user.id);
  return ok(data);
});
