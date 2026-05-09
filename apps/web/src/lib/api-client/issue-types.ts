import type {
  CreateIssueTypeInput,
  IssueTypeDTO,
  UpdateIssueTypeInput,
} from "@/lib/validations/issue-type-schema";

import { apiFetch } from "./fetch";

export function listIssueTypesRequest(projectId: string): Promise<IssueTypeDTO[]> {
  return apiFetch<IssueTypeDTO[]>(
    `/api/v1/projects/${projectId}/issue-types`,
    { method: "GET" },
  );
}

export function createIssueTypeRequest(
  projectId: string,
  input: CreateIssueTypeInput,
): Promise<IssueTypeDTO> {
  return apiFetch<IssueTypeDTO>(
    `/api/v1/projects/${projectId}/issue-types`,
    { method: "POST", json: input },
  );
}

export function updateIssueTypeRequest(
  projectId: string,
  typeId: string,
  patch: UpdateIssueTypeInput,
): Promise<IssueTypeDTO> {
  return apiFetch<IssueTypeDTO>(
    `/api/v1/projects/${projectId}/issue-types/${typeId}`,
    { method: "PATCH", json: patch },
  );
}

export function deleteIssueTypeRequest(
  projectId: string,
  typeId: string,
): Promise<void> {
  return apiFetch<void>(
    `/api/v1/projects/${projectId}/issue-types/${typeId}`,
    { method: "DELETE" },
  );
}
