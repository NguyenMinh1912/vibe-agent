import type {
  CreateDocumentInput,
  DocumentDTO,
  ListDocumentsQuery,
  UpdateDocumentInput,
} from "@/lib/validations/document-schema";

import { apiFetch } from "./fetch";

export function listDocumentsRequest(
  query: ListDocumentsQuery,
): Promise<DocumentDTO[]> {
  const params = new URLSearchParams({
    linkEntity: query.linkEntity,
    linkId: query.linkId,
  });
  return apiFetch<DocumentDTO[]>(`/api/v1/documents?${params.toString()}`, {
    method: "GET",
  });
}

export function getDocumentRequest(id: string): Promise<DocumentDTO> {
  return apiFetch<DocumentDTO>(`/api/v1/documents/${id}`, { method: "GET" });
}

export function createDocumentRequest(
  input: CreateDocumentInput,
): Promise<DocumentDTO> {
  return apiFetch<DocumentDTO>("/api/v1/documents", {
    method: "POST",
    json: input,
  });
}

export function updateDocumentRequest(
  id: string,
  patch: UpdateDocumentInput,
): Promise<DocumentDTO> {
  return apiFetch<DocumentDTO>(`/api/v1/documents/${id}`, {
    method: "PATCH",
    json: patch,
  });
}

export function deleteDocumentRequest(id: string): Promise<void> {
  return apiFetch<void>(`/api/v1/documents/${id}`, { method: "DELETE" });
}
