import "server-only";

import { env } from "@/config/env";
import { notificationHref } from "@/lib/notifications/notification-link";
import {
  hasActiveTokenForUser,
  listActiveTokensForUser,
  revokeTokens,
} from "@/server/push-tokens/user-device.repository";

import type { NotificationChannel } from "../notification.dispatcher";
import { getFcmMessaging, isFcmConfigured } from "./fcm-admin";

// FCM error codes that mean "this token is dead, stop sending to it."
// Anything else is a transient failure we leave the token in place for.
const PERMANENT_TOKEN_ERRORS = new Set([
  "messaging/registration-token-not-registered",
  "messaging/invalid-registration-token",
  "messaging/invalid-argument",
]);

export const fcmChannel: NotificationChannel = {
  key: "fcm",
  async isEnabledFor({ userId }) {
    if (!isFcmConfigured()) return false;
    return hasActiveTokenForUser(userId);
  },
  async deliver({ target, dto }) {
    const messaging = await getFcmMessaging();
    if (!messaging) {
      // Treat "not configured" as a no-op rather than a delivery
      // failure — the websocket channel already covered the user.
      return;
    }

    const devices = await listActiveTokensForUser(target.userId);
    if (devices.length === 0) return;
    const tokens = devices.map((d) => d.token);

    const title = buildTitle(dto);
    const body = buildBody(dto);
    const link = buildLink(dto);

    const response = await messaging.sendEachForMulticast({
      tokens,
      // The `data` block is what the service worker reads on background
      // pushes; mirror the visible fields so the SW can re-render them.
      data: {
        notificationId: dto.id,
        targetId: dto.targetId,
        type: dto.type,
        title,
        body,
        link: link ?? "",
      },
      notification: { title, body },
      webpush: {
        fcmOptions: link ? { link } : undefined,
        notification: {
          icon: "/icon.svg",
          badge: "/icon.svg",
        },
      },
    });

    // Collect tokens that came back as permanently invalid so we revoke
    // them before the next dispatch. Transient errors are left untouched.
    const deadTokens: string[] = [];
    response.responses.forEach((r, i) => {
      if (r.success) return;
      const code = r.error?.code;
      const token = tokens[i];
      if (code && token && PERMANENT_TOKEN_ERRORS.has(code)) {
        deadTokens.push(token);
      }
    });
    if (deadTokens.length > 0) await revokeTokens(deadTokens);

    if (response.successCount === 0) {
      // Every device failed — surface as a delivery failure so the
      // dispatcher records it on the target row.
      const firstErr = response.responses.find((r) => r.error)?.error;
      throw new Error(
        firstErr?.message ?? `All ${tokens.length} FCM sends failed`,
      );
    }
  },
};

function buildTitle(dto: {
  type: string;
  actor: { name: string };
  payload: { issueKey?: string; issueTitle?: string };
}): string {
  const issueRef = dto.payload.issueKey ?? dto.payload.issueTitle ?? "an issue";
  switch (dto.type) {
    case "comment_created":
      return `${dto.actor.name} commented on ${issueRef}`;
    case "comment_mention":
      return `${dto.actor.name} mentioned you on ${issueRef}`;
    case "session_succeeded":
      return `Agent run finished on ${issueRef}`;
    case "session_failed":
      return `Agent run failed on ${issueRef}`;
    default:
      return `Update on ${issueRef}`;
  }
}

function buildBody(dto: {
  payload: { snippet?: string; issueTitle?: string };
}): string {
  if (
    typeof dto.payload.snippet === "string" &&
    dto.payload.snippet.length > 0
  ) {
    return dto.payload.snippet;
  }
  return dto.payload.issueTitle ?? "";
}

function buildLink(dto: Parameters<typeof notificationHref>[0]): string | null {
  const path = notificationHref(dto);
  if (!path) return null;
  // FCM `webpush.fcmOptions.link` and SW click handling both expect a
  // fully-qualified URL. VIBE_WEB_URL is configured server-side already.
  return new URL(path, env.VIBE_WEB_URL).toString();
}
