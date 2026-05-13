import {
  created,
  handler,
  noContent,
  parseJson,
  requireSession,
} from "@/lib/api";
import {
  RegisterPushTokenSchema,
  RevokePushTokenSchema,
} from "@/lib/validations/push-token-schema";
import {
  registerPushToken,
  revokePushToken,
} from "@/server/push-tokens/service";

export const POST = handler(async (req) => {
  const session = await requireSession(req);
  const input = await parseJson(req, RegisterPushTokenSchema);
  const result = await registerPushToken(session.user.id, input);
  return created(result);
});

export const DELETE = handler(async (req) => {
  const session = await requireSession(req);
  // The sign-out flow calls DELETE with no body — accept that as
  // "revoke everything for this user" rather than 422'ing on empty JSON.
  let input: { token?: string } = {};
  const ctype = req.headers.get("content-type") ?? "";
  if (ctype.includes("application/json")) {
    const text = await req.text();
    if (text.trim().length > 0) {
      input = RevokePushTokenSchema.parse(JSON.parse(text));
    }
  }
  await revokePushToken(session.user.id, input);
  return noContent();
});
