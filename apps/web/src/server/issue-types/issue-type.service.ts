import "server-only";

import { ApiError } from "@/lib/api";
import type { IssueType } from "@/lib/db/schema/issue-types";
import type {
  CreateIssueTypeInput,
  IssueTypeDTO,
  UpdateIssueTypeInput,
} from "@/lib/validations/issue-type-schema";

import {
  deleteIssueType as deleteIssueTypeRow,
  findIssueTypeById,
  insertIssueType,
  listIssueTypesByProject,
  updateIssueType as updateIssueTypeRow,
} from "./issue-type.repository";

function toIssueTypeDTO(row: IssueType): IssueTypeDTO {
  return {
    id: row.id,
    projectId: row.projectId,
    name: row.name,
    color: row.color,
    icon: row.icon ?? null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export async function listIssueTypes(projectId: string): Promise<IssueTypeDTO[]> {
  const rows = await listIssueTypesByProject(projectId);
  return rows.map(toIssueTypeDTO);
}

export async function createIssueType(
  projectId: string,
  input: CreateIssueTypeInput,
): Promise<IssueTypeDTO> {
  const row = await insertIssueType({
    projectId,
    name: input.name,
    color: input.color ?? "#6B7280",
    icon: input.icon ?? null,
  });
  return toIssueTypeDTO(row);
}

export async function updateIssueType(
  id: string,
  patch: UpdateIssueTypeInput,
): Promise<IssueTypeDTO> {
  const row = await updateIssueTypeRow(id, patch);
  if (!row) throw ApiError.notFound("Issue type not found");
  return toIssueTypeDTO(row);
}

export async function deleteIssueType(id: string): Promise<void> {
  const ok = await deleteIssueTypeRow(id);
  if (!ok) throw ApiError.notFound("Issue type not found");
}

export async function getIssueTypeById(id: string): Promise<IssueTypeDTO> {
  const row = await findIssueTypeById(id);
  if (!row) throw ApiError.notFound("Issue type not found");
  return toIssueTypeDTO(row);
}
