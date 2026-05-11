import { ApiError, handler, ok, requireSession } from "@/lib/api";
import { findUserById } from "@/server/auth/user.repository";

export const GET = handler(async (req) => {
  const session = await requireSession(req);
  const user = await findUserById(session.user.id);
  if (!user) throw ApiError.unauthorized();
  return ok({
    user: {
      id: user.id,
      email: user.email,
      name: user.name,
      role: user.role,
      activeHostId: user.activeHostId ?? null,
    },
  });
});
