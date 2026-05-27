import type { GlobalTerminalDTO } from "@/lib/validations/global-terminal-schema";
import type {
  CreateIssueInput,
  CreatePrInput,
  CreatePullRequestAccepted,
  IssueCommitsDTO,
  IssueDiffDTO,
  IssueDTO,
  IssueKind,
  IssuePriority,
  IssueStatus,
  UpdateIssueInput,
} from "@/lib/validations/issue-schema";
import type { PullRequestDTO as GithubPullRequestDTO } from "@/lib/validations/pull-request-schema";
import type { SessionDTO } from "@/lib/validations/session-schema";

import { apiFetch, apiFetchWithMeta } from "./fetch";

export type ListIssuesRequestInput = {
  projectId: string;
  page?: number;
  pageSize?: number;
  status?: IssueStatus | IssueStatus[];
  priority?: IssuePriority;
  kind?: IssueKind;
  q?: string;
  // List only children of this issue. Mutually exclusive with
  // `topLevelOnly` — the server prefers `parentIssueId` when both are set.
  parentIssueId?: string;
  // List only issues with no parent (the top-level view).
  topLevelOnly?: boolean;
};

export type ListIssuesPage = {
  items: IssueDTO[];
  total: number;
  page: number;
  pageSize: number;
};

export async function listIssuesRequest(
  query: ListIssuesRequestInput,
): Promise<ListIssuesPage> {
  const params = new URLSearchParams();
  params.set("projectId", query.projectId);
  if (query.page) params.set("page", String(query.page));
  if (query.pageSize) params.set("pageSize", String(query.pageSize));
  if (query.status) {
    const statuses = Array.isArray(query.status) ? query.status : [query.status];
    for (const s of statuses) params.append("status", s);
  }
  if (query.priority) params.set("priority", query.priority);
  if (query.kind) params.set("kind", query.kind);
  if (query.q && query.q.trim().length > 0) params.set("q", query.q);
  if (query.parentIssueId) params.set("parentIssueId", query.parentIssueId);
  if (query.topLevelOnly) params.set("topLevelOnly", "true");
  const { data, meta } = await apiFetchWithMeta<IssueDTO[]>(
    `/api/v1/issues?${params.toString()}`,
    { method: "GET" },
  );
  return {
    items: data,
    total: typeof meta?.total === "number" ? meta.total : data.length,
    page: typeof meta?.page === "number" ? meta.page : query.page ?? 1,
    pageSize:
      typeof meta?.pageSize === "number"
        ? meta.pageSize
        : query.pageSize ?? data.length,
  };
}

export function getIssueRequest(id: string): Promise<IssueDTO> {
  return apiFetch<IssueDTO>(`/api/v1/issues/${id}`, { method: "GET" });
}

export function createIssueRequest(
  input: CreateIssueInput,
): Promise<IssueDTO> {
  return apiFetch<IssueDTO>("/api/v1/issues", {
    method: "POST",
    json: input,
  });
}

export function updateIssueRequest(
  id: string,
  patch: UpdateIssueInput,
): Promise<IssueDTO> {
  return apiFetch<IssueDTO>(`/api/v1/issues/${id}`, {
    method: "PATCH",
    json: patch,
  });
}

export function deleteIssueRequest(id: string): Promise<void> {
  return apiFetch<void>(`/api/v1/issues/${id}`, { method: "DELETE" });
}

// Clears the issue's pending-question dot — called when the user opens the
// issue drawer or a session detail page (VIBE-281). Idempotent server-side.
export function markIssueQuestionsSeenRequest(
  id: string,
): Promise<{ ok: boolean }> {
  return apiFetch<{ ok: boolean }>(`/api/v1/issues/${id}/questions/seen`, {
    method: "POST",
  });
}

export type CleanupIssueResponse = {
  removedSessions: number;
};

export function cleanupIssueRequest(
  id: string,
): Promise<CleanupIssueResponse> {
  return apiFetch<CleanupIssueResponse>(`/api/v1/issues/${id}/cleanup`, {
    method: "POST",
  });
}

export type OpenEditorResponse = {
  /**
   * When set, the caller should navigate to this URL so the user's local
   * VS Code (with Remote-SSH) handles the worktree. When null, VS Code was
   * already spawned on the server.
   */
  url: string | null;
};

export function openIssueWorktreeInEditorRequest(
  issueId: string,
): Promise<OpenEditorResponse> {
  return apiFetch<OpenEditorResponse>(
    `/api/v1/issues/${issueId}/open-editor`,
    { method: "POST" },
  );
}

export function openIssueTerminalRequest(
  issueId: string,
): Promise<GlobalTerminalDTO> {
  return apiFetch<GlobalTerminalDTO>(
    `/api/v1/issues/${issueId}/open-terminal`,
    { method: "POST" },
  );
}

export function getActivePreviewRequest(
  issueId: string,
): Promise<SessionDTO | null> {
  return apiFetch<SessionDTO | null>(
    `/api/v1/issues/${issueId}/preview`,
    { method: "GET" },
  );
}

export function startPreviewRequest(issueId: string): Promise<SessionDTO> {
  return apiFetch<SessionDTO>(`/api/v1/issues/${issueId}/preview`, {
    method: "POST",
  });
}

export function stopPreviewRequest(issueId: string): Promise<void> {
  return apiFetch<void>(`/api/v1/issues/${issueId}/preview`, {
    method: "DELETE",
  });
}

export function getIssueDiffRequest(
  issueId: string,
  commits?: string[],
): Promise<IssueDiffDTO> {
  const params = commits && commits.length > 0
    ? `?commits=${commits.join(",")}`
    : "";
  return apiFetch<IssueDiffDTO>(`/api/v1/issues/${issueId}/diff${params}`, {
    method: "GET",
  });
}

export function getIssueCommitsRequest(
  issueId: string,
): Promise<IssueCommitsDTO> {
  return apiFetch<IssueCommitsDTO>(`/api/v1/issues/${issueId}/commits`, {
    method: "GET",
  });
}

export function createPullRequestRequest(
  issueId: string,
  input: CreatePrInput,
): Promise<CreatePullRequestAccepted> {
  return apiFetch<CreatePullRequestAccepted>(
    `/api/v1/issues/${issueId}/pr`,
    {
      method: "POST",
      json: input,
    },
  );
}

export function getIssuePullRequestRequest(
  issueId: string,
): Promise<GithubPullRequestDTO | null> {
  return apiFetch<GithubPullRequestDTO | null>(`/api/v1/issues/${issueId}/pr`, {
    method: "GET",
  });
}
