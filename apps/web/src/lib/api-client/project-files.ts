import type {
  WorktreeFileContentDTO,
  WorktreeTreeDTO,
} from "@/lib/validations/editor-schema";

import { apiFetch } from "./fetch";

/** List a directory of documentation files under the project's repo checkout. */
export function getProjectFileTreeRequest(
  projectId: string,
  relPath?: string,
): Promise<WorktreeTreeDTO> {
  const params = new URLSearchParams();
  if (relPath) params.set("path", relPath);
  const qs = params.toString();
  const url = qs
    ? `/api/v1/projects/${projectId}/files/tree?${qs}`
    : `/api/v1/projects/${projectId}/files/tree`;
  return apiFetch<WorktreeTreeDTO>(url, { method: "GET" });
}

/** Read a documentation file's contents from the project's repo checkout. */
export function getProjectFileRequest(
  projectId: string,
  relPath: string,
): Promise<WorktreeFileContentDTO> {
  const params = new URLSearchParams({ path: relPath });
  return apiFetch<WorktreeFileContentDTO>(
    `/api/v1/projects/${projectId}/files/content?${params.toString()}`,
    { method: "GET" },
  );
}
