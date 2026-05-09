import type {
  WorktreeFileContentDTO,
  WorktreeTreeDTO,
} from "@/lib/validations/editor-schema";

import { apiFetch } from "./fetch";

export function getWorktreeTreeRequest(
  issueId: string,
  relPath?: string,
): Promise<WorktreeTreeDTO> {
  const params = new URLSearchParams();
  if (relPath) params.set("path", relPath);
  const qs = params.toString();
  const url = qs
    ? `/api/v1/issues/${issueId}/files/tree?${qs}`
    : `/api/v1/issues/${issueId}/files/tree`;
  return apiFetch<WorktreeTreeDTO>(url, { method: "GET" });
}

export function getWorktreeFileRequest(
  issueId: string,
  relPath: string,
): Promise<WorktreeFileContentDTO> {
  const params = new URLSearchParams({ path: relPath });
  return apiFetch<WorktreeFileContentDTO>(
    `/api/v1/issues/${issueId}/files/content?${params.toString()}`,
    { method: "GET" },
  );
}

export function saveWorktreeFileRequest(
  issueId: string,
  input: { path: string; content: string },
): Promise<WorktreeFileContentDTO> {
  return apiFetch<WorktreeFileContentDTO>(
    `/api/v1/issues/${issueId}/files/content`,
    { method: "PUT", json: input },
  );
}
