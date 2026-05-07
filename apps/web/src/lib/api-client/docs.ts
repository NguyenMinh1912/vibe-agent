import type {
  DocFileWriteInput,
  DocPageDTO,
} from "@/lib/validations/docs-schema";
import type { WorktreeFileContentDTO } from "@/lib/validations/editor-schema";

import { apiFetch } from "./fetch";

export function listIssueDocsRequest(issueId: string): Promise<DocPageDTO[]> {
  return apiFetch<DocPageDTO[]>(`/api/v1/issues/${issueId}/docs`, {
    method: "GET",
  });
}

export function saveIssueDocRequest(
  issueId: string,
  input: DocFileWriteInput,
): Promise<WorktreeFileContentDTO> {
  return apiFetch<WorktreeFileContentDTO>(
    `/api/v1/issues/${issueId}/docs/content`,
    { method: "PUT", json: input },
  );
}
