import { handler, ok, parseJson } from "@/lib/api";
import { LoginSchema } from "@/lib/validations/auth-schema";
import { attachSessionCookie, loginUser } from "@/server/auth";

export const POST = handler(async (req) => {
  const input = await parseJson(req, LoginSchema);
  const { user, token, expiresAt } = await loginUser(input);
  const res = ok({ user });
  attachSessionCookie(res, token, expiresAt);
  return res;
});
