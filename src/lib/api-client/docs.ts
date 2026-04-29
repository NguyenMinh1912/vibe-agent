import type {
  CreateDocInput,
  DocDTO,
  UpdateDocInput,
} from "@/lib/validations/doc-schema";

import { apiFetch } from "./fetch";

export function listDocsRequest(projectId: string): Promise<DocDTO[]> {
  return apiFetch<DocDTO[]>(`/api/v1/projects/${projectId}/docs`, {
    method: "GET",
  });
}

export function createDocRequest(
  projectId: string,
  input: CreateDocInput,
): Promise<DocDTO> {
  return apiFetch<DocDTO>(`/api/v1/projects/${projectId}/docs`, {
    method: "POST",
    json: input,
  });
}

export function getDocRequest(docId: string): Promise<DocDTO> {
  return apiFetch<DocDTO>(`/api/v1/docs/${docId}`, { method: "GET" });
}

export function updateDocRequest(
  docId: string,
  patch: UpdateDocInput,
): Promise<DocDTO> {
  return apiFetch<DocDTO>(`/api/v1/docs/${docId}`, {
    method: "PATCH",
    json: patch,
  });
}

export function deleteDocRequest(docId: string): Promise<void> {
  return apiFetch<void>(`/api/v1/docs/${docId}`, { method: "DELETE" });
}
