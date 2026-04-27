import type { InboxIssueDTO } from "@/lib/validations/issue-schema";

import { apiFetch } from "./fetch";

export function listInboxIssuesRequest(
  query: { limit?: number } = {},
): Promise<InboxIssueDTO[]> {
  const params = new URLSearchParams();
  if (query.limit) params.set("limit", String(query.limit));
  const qs = params.toString();
  return apiFetch<InboxIssueDTO[]>(
    `/api/v1/inbox${qs ? `?${qs}` : ""}`,
    { method: "GET" },
  );
}
