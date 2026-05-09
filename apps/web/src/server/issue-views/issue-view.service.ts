import "server-only";

import { ApiError } from "@/lib/api";
import type { IssueView } from "@/lib/db/schema/issue-views";
import { JqlParseError, parseIssueQuery } from "@/lib/issue-search";
import type {
  CreateIssueViewInput,
  IssueViewDTO,
  UpdateIssueViewInput,
} from "@/lib/validations/issue-view-schema";

import {
  deleteIssueView as deleteIssueViewRow,
  findIssueViewById,
  insertIssueView,
  listIssueViewsByProject,
  nextIssueViewPosition,
  updateIssueView as updateIssueViewRow,
} from "./issue-view.repository";

function toIssueViewDTO(row: IssueView): IssueViewDTO {
  return {
    id: row.id,
    projectId: row.projectId,
    name: row.name,
    jql: row.jql,
    position: row.position,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

// Reject unparseable JQL up front so a saved view can't permanently break
// the issues list. Empty strings are valid and mean "show everything".
function assertValidJql(jql: string) {
  if (jql.trim().length === 0) return;
  try {
    parseIssueQuery(jql);
  } catch (err) {
    if (err instanceof JqlParseError) {
      throw ApiError.badRequest(`Invalid JQL: ${err.message}`, {
        position: err.position,
      });
    }
    throw err;
  }
}

export async function listIssueViews(
  projectId: string,
): Promise<IssueViewDTO[]> {
  const rows = await listIssueViewsByProject(projectId);
  return rows.map(toIssueViewDTO);
}

export async function createIssueView(
  projectId: string,
  input: CreateIssueViewInput,
): Promise<IssueViewDTO> {
  const jql = input.jql ?? "";
  assertValidJql(jql);
  const position = await nextIssueViewPosition(projectId);
  const row = await insertIssueView({
    projectId,
    name: input.name,
    jql,
    position,
  });
  return toIssueViewDTO(row);
}

export async function updateIssueView(
  id: string,
  patch: UpdateIssueViewInput,
): Promise<IssueViewDTO> {
  if (patch.jql != null) assertValidJql(patch.jql);
  const row = await updateIssueViewRow(id, patch);
  if (!row) throw ApiError.notFound("View not found");
  return toIssueViewDTO(row);
}

export async function deleteIssueView(id: string): Promise<void> {
  const ok = await deleteIssueViewRow(id);
  if (!ok) throw ApiError.notFound("View not found");
}

export async function getIssueViewById(id: string): Promise<IssueViewDTO> {
  const row = await findIssueViewById(id);
  if (!row) throw ApiError.notFound("View not found");
  return toIssueViewDTO(row);
}
