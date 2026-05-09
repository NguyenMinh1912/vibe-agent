import "server-only";

import { ApiError } from "@/lib/api";
import { JqlParseError, parseIssueQuery } from "@/lib/issue-search";
import type {
  CreateIssueCircleInput,
  IssueCircleDTO,
  ListCircleIssuesQuery,
  UpdateIssueCircleInput,
} from "@/lib/validations/issue-circle-schema";
import type { IssueDTO } from "@/lib/validations/issue-schema";
import { listIssues } from "@/server/issues";

import {
  attachIssuesToCircle,
  deleteIssueCircle as deleteIssueCircleRow,
  detachIssueFromCircle,
  findIssueCircleById,
  insertIssueCircle,
  listCircleIssueIds,
  listIssueCirclesByProject,
  nextIssueCirclePosition,
  updateIssueCircle as updateIssueCircleRow,
  type IssueCircleWithCount,
} from "./issue-circle.repository";

function toCircleDTO(row: IssueCircleWithCount): IssueCircleDTO {
  return {
    id: row.id,
    projectId: row.projectId,
    name: row.name,
    description: row.description ?? null,
    position: row.position,
    issueCount: row.issueCount,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

// Reject unparseable JQL up front, mirroring the issue-views service so
// the circle issues list can't choke on a bad search string.
function assertValidJql(jql: string | undefined) {
  if (!jql || jql.trim().length === 0) return;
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

export async function listIssueCircles(
  projectId: string,
  opts: { limit?: number } = {},
): Promise<IssueCircleDTO[]> {
  const rows = await listIssueCirclesByProject(projectId, opts);
  return rows.map(toCircleDTO);
}

export async function getIssueCircleById(id: string): Promise<IssueCircleDTO> {
  const row = await findIssueCircleById(id);
  if (!row) throw ApiError.notFound("Circle not found");
  return toCircleDTO(row);
}

export async function createIssueCircle(
  projectId: string,
  input: CreateIssueCircleInput,
): Promise<IssueCircleDTO> {
  const description = input.description?.trim() ?? "";
  const position = await nextIssueCirclePosition(projectId);
  const row = await insertIssueCircle({
    projectId,
    name: input.name,
    description: description.length > 0 ? description : null,
    position,
  });
  return toCircleDTO({ ...row, issueCount: 0 });
}

export async function updateIssueCircle(
  id: string,
  patch: UpdateIssueCircleInput,
): Promise<IssueCircleDTO> {
  const next: Record<string, unknown> = {};
  if (patch.name != null) next.name = patch.name;
  if (patch.description != null) {
    const trimmed = patch.description.trim();
    next.description = trimmed.length > 0 ? trimmed : null;
  }
  if (patch.position != null) next.position = patch.position;
  const row = await updateIssueCircleRow(id, next);
  if (!row) throw ApiError.notFound("Circle not found");
  const refreshed = await findIssueCircleById(row.id);
  return toCircleDTO(refreshed ?? { ...row, issueCount: 0 });
}

export async function deleteIssueCircle(id: string): Promise<void> {
  const ok = await deleteIssueCircleRow(id);
  if (!ok) throw ApiError.notFound("Circle not found");
}

export async function listIssuesInCircle(
  circleId: string,
  q: ListCircleIssuesQuery,
): Promise<{
  items: IssueDTO[];
  total: number;
  page: number;
  pageSize: number;
}> {
  const circle = await findIssueCircleById(circleId);
  if (!circle) throw ApiError.notFound("Circle not found");
  assertValidJql(q.q);
  const ids = await listCircleIssueIds(circleId);
  if (ids.length === 0) {
    return { items: [], total: 0, page: q.page, pageSize: q.pageSize };
  }
  // Re-use the standard listIssues service so circle pages get the same
  // agent-snapshot enrichment, JQL parsing, and kind defaulting as the
  // project issues page. The `ids` filter narrows results to the circle.
  return listIssues({
    projectId: circle.projectId,
    page: q.page,
    pageSize: q.pageSize,
    status: q.status,
    priority: q.priority,
    q: q.q,
    ids,
  });
}

export async function addIssuesToCircle(
  circleId: string,
  issueIds: string[],
): Promise<{ added: string[] }> {
  const circle = await findIssueCircleById(circleId);
  if (!circle) throw ApiError.notFound("Circle not found");
  const added = await attachIssuesToCircle(
    circleId,
    circle.projectId,
    issueIds,
  );
  return { added };
}

export async function removeIssueFromCircle(
  circleId: string,
  issueId: string,
): Promise<void> {
  const removed = await detachIssueFromCircle(circleId, issueId);
  if (!removed) throw ApiError.notFound("Issue not in circle");
}
