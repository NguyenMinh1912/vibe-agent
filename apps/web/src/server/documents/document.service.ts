import "server-only";

import { ApiError } from "@/lib/api";
import type { Document } from "@/lib/db/schema/documents";
import type {
  CreateDocumentInput,
  DocumentDTO,
  ListDocumentsQuery,
  UpdateDocumentInput,
} from "@/lib/validations/document-schema";

import {
  deleteDocument as deleteDocumentRow,
  findDocumentById,
  findDocumentLink,
  insertDocument,
  listDocumentsByLink,
  updateDocument as updateDocumentRow,
} from "./document.repository";
import { publishDocumentEvent } from "./document.events";

function toDocumentDTO(row: Document): DocumentDTO {
  return {
    id: row.id,
    type: row.type,
    linkEntity: row.linkEntity,
    linkId: row.linkId,
    parentId: row.parentId,
    metadata: row.metadata ?? null,
    title: row.title,
    content: row.content,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export async function listDocuments(
  q: ListDocumentsQuery,
): Promise<DocumentDTO[]> {
  const rows = await listDocumentsByLink(q);
  return rows.map(toDocumentDTO);
}

export async function getDocumentById(id: string): Promise<DocumentDTO> {
  const row = await findDocumentById(id);
  if (!row) throw ApiError.notFound("Document not found");
  return toDocumentDTO(row);
}

export async function createDocument(
  input: CreateDocumentInput,
): Promise<DocumentDTO> {
  // A child must live under the same (linkEntity, linkId) as its parent —
  // otherwise the tree would span unrelated resources.
  if (input.parentId) {
    const parent = await findDocumentLink(input.parentId);
    if (!parent) throw ApiError.notFound("Parent document not found");
    if (
      parent.linkEntity !== input.linkEntity ||
      parent.linkId !== input.linkId
    ) {
      throw ApiError.unprocessable(
        "Parent document belongs to a different resource",
      );
    }
  }

  const row = await insertDocument({
    type: input.type ?? "md",
    linkEntity: input.linkEntity,
    linkId: input.linkId,
    parentId: input.parentId ?? null,
    metadata: input.metadata ?? null,
    title: input.title,
    content: input.content ?? null,
  });
  const dto = toDocumentDTO(row);
  publishDocumentEvent(dto.linkId, { type: "document.created", document: dto });
  return dto;
}

export async function updateDocument(
  id: string,
  patch: UpdateDocumentInput,
): Promise<DocumentDTO> {
  const existing = await findDocumentById(id);
  if (!existing) throw ApiError.notFound("Document not found");

  if (patch.parentId !== undefined && patch.parentId !== null) {
    if (patch.parentId === id) {
      throw ApiError.unprocessable("Document cannot be its own parent");
    }
    const parent = await findDocumentLink(patch.parentId);
    if (!parent) throw ApiError.notFound("Parent document not found");
    if (
      parent.linkEntity !== existing.linkEntity ||
      parent.linkId !== existing.linkId
    ) {
      throw ApiError.unprocessable(
        "Parent document belongs to a different resource",
      );
    }
  }

  const row = await updateDocumentRow(id, {
    ...(patch.type !== undefined ? { type: patch.type } : {}),
    ...(patch.parentId !== undefined ? { parentId: patch.parentId } : {}),
    ...(patch.title !== undefined ? { title: patch.title } : {}),
    ...(patch.content !== undefined ? { content: patch.content } : {}),
  });
  if (!row) throw ApiError.notFound("Document not found");
  const dto = toDocumentDTO(row);
  publishDocumentEvent(dto.linkId, { type: "document.updated", document: dto });
  return dto;
}

export async function deleteDocument(id: string): Promise<void> {
  // Fetch first so we know which resource to broadcast the deletion under.
  const existing = await findDocumentById(id);
  if (!existing) throw ApiError.notFound("Document not found");
  const ok = await deleteDocumentRow(id);
  if (!ok) throw ApiError.notFound("Document not found");
  publishDocumentEvent(existing.linkId, {
    type: "document.deleted",
    documentId: id,
  });
}
