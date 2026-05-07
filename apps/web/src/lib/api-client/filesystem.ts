import type {
  BrowseFolderDTO,
  CreateFolderDTO,
  CreateFolderInput,
  ProjectFileEntryDTO,
} from "@/lib/validations/filesystem-schema";

import { apiFetch } from "./fetch";

export function browseFolderRequest(path?: string): Promise<BrowseFolderDTO> {
  const params = new URLSearchParams();
  if (path && path.length > 0) params.set("path", path);
  const qs = params.toString();
  const url = qs
    ? `/api/v1/filesystem/browse?${qs}`
    : `/api/v1/filesystem/browse`;
  return apiFetch<BrowseFolderDTO>(url, { method: "GET" });
}

export function createFolderRequest(
  input: CreateFolderInput,
): Promise<CreateFolderDTO> {
  return apiFetch<CreateFolderDTO>(`/api/v1/filesystem/create-folder`, {
    method: "POST",
    json: input,
  });
}

export function searchProjectFilesRequest(
  projectId: string,
  options: { q?: string; limit?: number; signal?: AbortSignal } = {},
): Promise<ProjectFileEntryDTO[]> {
  const params = new URLSearchParams();
  if (options.q) params.set("q", options.q);
  if (options.limit) params.set("limit", String(options.limit));
  const qs = params.toString();
  const url = qs
    ? `/api/v1/projects/${projectId}/files?${qs}`
    : `/api/v1/projects/${projectId}/files`;
  return apiFetch<ProjectFileEntryDTO[]>(url, {
    method: "GET",
    signal: options.signal,
  });
}
