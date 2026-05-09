import type {
  ListNotificationsQuery,
  ListNotificationsResult,
  NotificationDTO,
  UnreadCountDTO,
} from "@/lib/validations/notification-schema";

import { apiFetch, apiFetchWithMeta } from "./fetch";

export async function listNotificationsRequest(
  q: Partial<ListNotificationsQuery> = {},
): Promise<ListNotificationsResult> {
  const params = new URLSearchParams();
  if (q.cursor) params.set("cursor", q.cursor);
  if (q.limit) params.set("limit", String(q.limit));
  if (q.filter) params.set("filter", q.filter);
  const qs = params.toString();
  const path = qs ? `/api/v1/notifications?${qs}` : "/api/v1/notifications";
  const { data, meta } = await apiFetchWithMeta<NotificationDTO[]>(path, {
    method: "GET",
  });
  const nextCursor =
    meta && typeof meta.nextCursor === "string" ? meta.nextCursor : null;
  return { items: data, nextCursor };
}

export function unreadNotificationCountRequest(): Promise<UnreadCountDTO> {
  return apiFetch<UnreadCountDTO>("/api/v1/notifications/unread-count", {
    method: "GET",
  });
}

export function markNotificationReadRequest(
  targetId: string,
): Promise<NotificationDTO> {
  return apiFetch<NotificationDTO>(
    `/api/v1/notifications/${targetId}/read`,
    { method: "PATCH" },
  );
}

export function markAllNotificationsReadRequest(): Promise<UnreadCountDTO> {
  return apiFetch<UnreadCountDTO>("/api/v1/notifications/read-all", {
    method: "POST",
  });
}
