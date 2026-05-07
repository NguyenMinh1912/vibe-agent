import { created, handler, parseJson } from "@/lib/api";
import { RegisterSchema } from "@/lib/validations/auth-schema";
import { attachSessionCookie, registerUser } from "@/server/auth";

export const POST = handler(async (req) => {
  const input = await parseJson(req, RegisterSchema);
  const { user, token, expiresAt } = await registerUser(input);
  const res = created({ user });
  attachSessionCookie(res, token, expiresAt);
  return res;
});
