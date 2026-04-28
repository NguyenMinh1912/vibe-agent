import type { GlobalTerminalDTO } from "@/lib/validations/global-terminal-schema";
import type {
  CreateIssueInput,
  CreatePrInput,
  IssueDiffDTO,
  IssueDTO,
  ListIssuesQuery,
  PullRequestDTO,
  UpdateIssueInput,
} from "@/lib/validations/issue-schema";
import type { SessionDTO } from "@/lib/validations/session-schema";

import { apiFetch } from "./fetch";

export function listIssuesRequest(
  query: { projectId: string } & Partial<Omit<ListIssuesQuery, "projectId">>,
): Promise<IssueDTO[]> {
  const params = new URLSearchParams();
  params.set("projectId", query.projectId);
  if (query.page) params.set("page", String(query.page));
  if (query.pageSize) params.set("pageSize", String(query.pageSize));
  if (query.status) params.set("status", query.status);
  if (query.priority) params.set("priority", query.priority);
  return apiFetch<IssueDTO[]>(`/api/v1/issues?${params.toString()}`, {
    method: "GET",
  });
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

export function getIssueDiffRequest(issueId: string): Promise<IssueDiffDTO> {
  return apiFetch<IssueDiffDTO>(`/api/v1/issues/${issueId}/diff`, {
    method: "GET",
  });
}

export function createPullRequestRequest(
  issueId: string,
  input: CreatePrInput,
): Promise<PullRequestDTO> {
  return apiFetch<PullRequestDTO>(`/api/v1/issues/${issueId}/pr`, {
    method: "POST",
    json: input,
  });
}
