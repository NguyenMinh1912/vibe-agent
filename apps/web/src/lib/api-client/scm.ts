import type {
  ScmCommitResultDTO,
  ScmFileDiffDTO,
  ScmStatusDTO,
} from "@/lib/validations/scm-schema";

import { apiFetch } from "./fetch";

export function getScmStatusRequest(issueId: string): Promise<ScmStatusDTO> {
  return apiFetch<ScmStatusDTO>(`/api/v1/issues/${issueId}/git/status`, {
    method: "GET",
  });
}

export function scmStageFilesRequest(
  issueId: string,
  paths: string[],
): Promise<void> {
  return apiFetch<void>(`/api/v1/issues/${issueId}/git/stage`, {
    method: "POST",
    json: { paths },
  });
}

export function scmUnstageFilesRequest(
  issueId: string,
  paths: string[],
): Promise<void> {
  return apiFetch<void>(`/api/v1/issues/${issueId}/git/unstage`, {
    method: "POST",
    json: { paths },
  });
}

export function scmDiscardChangesRequest(
  issueId: string,
  paths: string[],
): Promise<void> {
  return apiFetch<void>(`/api/v1/issues/${issueId}/git/discard`, {
    method: "POST",
    json: { paths },
  });
}

export function scmCommitRequest(
  issueId: string,
  message: string,
): Promise<ScmCommitResultDTO> {
  return apiFetch<ScmCommitResultDTO>(`/api/v1/issues/${issueId}/git/commit`, {
    method: "POST",
    json: { message },
  });
}

export function getScmFileDiffRequest(
  issueId: string,
  filePath: string,
  source: "staged" | "unstaged",
): Promise<ScmFileDiffDTO> {
  const params = new URLSearchParams({ path: filePath, source });
  return apiFetch<ScmFileDiffDTO>(
    `/api/v1/issues/${issueId}/git/file-diff?${params.toString()}`,
    { method: "GET" },
  );
}
