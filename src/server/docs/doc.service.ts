import "server-only";

import { ApiError } from "@/lib/api";
import type { ProjectDoc } from "@/lib/db/schema/project-docs";
import type {
  CreateDocInput,
  DocDTO,
  UpdateDocInput,
} from "@/lib/validations/doc-schema";
import { findProjectById } from "@/server/projects/project.repository";

import {
  deleteDocRow,
  findDocById,
  insertDoc,
  listDocsByProject,
  updateDocRow,
} from "./doc.repository";

function toDocDTO(row: ProjectDoc): DocDTO {
  return {
    id: row.id,
    projectId: row.projectId,
    title: row.title,
    content: row.content ?? null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export async function listDocs(projectId: string): Promise<DocDTO[]> {
  const project = await findProjectById(projectId);
  if (!project) throw ApiError.notFound("Project not found");
  const rows = await listDocsByProject(projectId);
  return rows.map(toDocDTO);
}

export async function createDoc(
  projectId: string,
  input: CreateDocInput,
): Promise<DocDTO> {
  const project = await findProjectById(projectId);
  if (!project) throw ApiError.notFound("Project not found");
  const row = await insertDoc({
    projectId,
    title: input.title,
    content: input.content ?? null,
  });
  return toDocDTO(row);
}

export async function getDoc(id: string): Promise<DocDTO> {
  const row = await findDocById(id);
  if (!row) throw ApiError.notFound("Doc not found");
  return toDocDTO(row);
}

export async function updateDoc(
  id: string,
  patch: UpdateDocInput,
): Promise<DocDTO> {
  const row = await updateDocRow(id, patch);
  if (!row) throw ApiError.notFound("Doc not found");
  return toDocDTO(row);
}

export async function deleteDoc(id: string): Promise<void> {
  const ok = await deleteDocRow(id);
  if (!ok) throw ApiError.notFound("Doc not found");
}
