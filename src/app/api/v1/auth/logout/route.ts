import { handler, ok } from "@/lib/api";
import { clearSessionCookie } from "@/server/auth";

export const POST = handler(async () => {
  const res = ok({ success: true });
  clearSessionCookie(res);
  return res;
});
