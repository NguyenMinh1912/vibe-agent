import "server-only";

import type { RegisterPushTokenInput } from "@/lib/validations/push-token-schema";

import {
  revokeAllForUser,
  revokeUserToken,
  upsertDevice,
} from "./user-device.repository";

export async function registerPushToken(
  userId: string,
  input: RegisterPushTokenInput,
): Promise<{ token: string }> {
  const device = await upsertDevice({
    userId,
    token: input.token,
    platform: input.platform,
    userAgent: input.userAgent ?? null,
  });
  return { token: device.token };
}

// Two shapes:
//   - { token } → revoke a specific token (used by service workers that
//     surface a stale registration).
//   - {} → revoke every active token for the user (called on sign-out
//     so a shared browser doesn't keep pushing to the previous account).
export async function revokePushToken(
  userId: string,
  args: { token?: string },
): Promise<void> {
  if (args.token) {
    await revokeUserToken(userId, args.token);
    return;
  }
  await revokeAllForUser(userId);
}
