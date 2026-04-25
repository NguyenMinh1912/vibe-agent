import type {
  CreateIssueInput,
  IssueDTO,
  ListIssuesQuery,
  UpdateIssueInput,
} from "@/lib/validations/issue-schema";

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

export function openIssueWorktreeInEditorRequest(
  issueId: string,
  sessionId?: string,
): Promise<void> {
  const qs = sessionId ? `?session=${encodeURIComponent(sessionId)}` : "";
  return apiFetch<void>(`/api/v1/issues/${issueId}/open-editor${qs}`, {
    method: "POST",
  });
}
