import type {
  CreateIssueViewInput,
  IssueViewDTO,
  UpdateIssueViewInput,
} from "@/lib/validations/issue-view-schema";

import { apiFetch } from "./fetch";

export function listIssueViewsRequest(
  projectId: string,
): Promise<IssueViewDTO[]> {
  return apiFetch<IssueViewDTO[]>(
    `/api/v1/projects/${projectId}/issue-views`,
    { method: "GET" },
  );
}

export function createIssueViewRequest(
  projectId: string,
  input: CreateIssueViewInput,
): Promise<IssueViewDTO> {
  return apiFetch<IssueViewDTO>(
    `/api/v1/projects/${projectId}/issue-views`,
    { method: "POST", json: input },
  );
}

export function updateIssueViewRequest(
  projectId: string,
  viewId: string,
  patch: UpdateIssueViewInput,
): Promise<IssueViewDTO> {
  return apiFetch<IssueViewDTO>(
    `/api/v1/projects/${projectId}/issue-views/${viewId}`,
    { method: "PATCH", json: patch },
  );
}

export function deleteIssueViewRequest(
  projectId: string,
  viewId: string,
): Promise<void> {
  return apiFetch<void>(
    `/api/v1/projects/${projectId}/issue-views/${viewId}`,
    { method: "DELETE" },
  );
}
