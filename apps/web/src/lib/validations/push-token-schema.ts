import { z } from "zod";

// FCM web tokens are long opaque strings (≈150–200 chars). The bounds
// are intentionally generous — Firebase doesn't publish a fixed length.
export const PUSH_TOKEN_PLATFORMS = ["web", "ios", "android"] as const;
export const PushTokenPlatformSchema = z.enum(PUSH_TOKEN_PLATFORMS);
export type PushTokenPlatform = z.infer<typeof PushTokenPlatformSchema>;

export const RegisterPushTokenSchema = z.object({
  token: z.string().trim().min(20).max(4096),
  platform: PushTokenPlatformSchema.default("web"),
  userAgent: z.string().max(512).optional(),
});
export type RegisterPushTokenInput = z.infer<typeof RegisterPushTokenSchema>;

// Both fields optional so the client can call DELETE with an empty body
// at sign-out time to revoke every device for the user, or with a token
// to revoke a specific one.
export const RevokePushTokenSchema = z.object({
  token: z.string().trim().min(20).max(4096).optional(),
});
export type RevokePushTokenInput = z.infer<typeof RevokePushTokenSchema>;
