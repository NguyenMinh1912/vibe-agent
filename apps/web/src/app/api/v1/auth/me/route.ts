import { ApiError, handler, ok, requireSession } from "@/lib/api";
import { toPublicUser } from "@/server/auth/auth.service";
import { findUserById } from "@/server/auth/user.repository";

export const GET = handler(async (req) => {
  const session = await requireSession(req);
  const user = await findUserById(session.user.id);
  if (!user) throw ApiError.unauthorized();
  return ok({ user: toPublicUser(user) });
});
