import "server-only";

import { ApiError } from "@/lib/api";
import type { Issue } from "@/lib/db/schema/issues";
import type { Session } from "@/lib/db/schema/sessions";
import type {
  CreateIssueInput,
  IssueAgentSnapshot,
  IssueDTO,
  IssueParentRef,
  ListIssuesQuery,
  UpdateIssueInput,
} from "@/lib/validations/issue-schema";
import type { AgentRunStatus } from "@/lib/validations/session-schema";
import {
  allocateNextIssueNumber,
  findProjectById,
} from "@/server/projects/project.repository";
import { getHostClient } from "@/server/host";
import { publishSessionEvent } from "@/server/sessions/session.events";
import {
  deleteSession as deleteSessionRow,
  findLatestAgentSessionByIssue,
  listSessionsByIssue,
} from "@/server/sessions/session.repository";
import { removeIssueWorktree } from "@/server/sessions/worktree";
import { linkIssueDescriptionUploads } from "@/server/uploads";

import { countAgentDocsForIssues } from "@/server/documents/document.repository";

import { publishIssueEvent } from "./issue.events";
import {
  deleteIssue as deleteIssueRow,
  findAncestorIds,
  findIssueById,
  findIssueParentRef,
  findLatestAgentSessionsForIssues,
  insertIssue,
  listIssuesPage,
  updateIssue as updateIssueRow,
} from "./issue.repository";
import { compileIssueQuery } from "./jql";

function sessionToAgentSnapshot(s: Session): IssueAgentSnapshot {
  return {
    status: s.agentRunStatus as AgentRunStatus,
    currentTask: s.currentTask,
    hasPendingQuestion: s.pendingQuestionAt != null,
    updatedAt: s.updatedAt.toISOString(),
  };
}

function toIssueDTO(
  row: Issue,
  agent: Session | null = null,
  parent: IssueParentRef | null = null,
  agentDocCount = 0,
): IssueDTO {
  return {
    id: row.id,
    projectId: row.projectId,
    key: row.key,
    title: row.title,
    description: row.description,
    kind: row.kind,
    status: row.status,
    priority: row.priority,
    typeId: row.typeId ?? null,
    parentIssueId: row.parentIssueId ?? null,
    parent,
    prUrl: row.prUrl,
    prCreationStatus: row.prCreationStatus,
    prCreationError: row.prCreationError,
    agent: agent ? sessionToAgentSnapshot(agent) : null,
    agentDocCount,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

// Count agent context docs for a single issue. Used by the single-issue
// paths (get/update/refresh) so the doc-count badge stays accurate when an
// `issue.updated` event replaces a row in the list.
async function agentDocCountForIssue(issueId: string): Promise<number> {
  const counts = await countAgentDocsForIssues([issueId]);
  return counts.get(issueId) ?? 0;
}

// Reject any parent assignment that would point at the issue itself,
// cross project boundaries, or create a cycle.
//
//   - On create, pass `issueId: null` — the new row has no descendants
//     yet, so only the same-project and self checks apply.
//   - On update, pass the issue's own id so the cycle walk can detect
//     `parent → ... → self`.
async function assertValidParent(opts: {
  issueId: string | null;
  parentIssueId: string;
  projectId: string;
}): Promise<void> {
  const { issueId, parentIssueId, projectId } = opts;
  if (issueId && parentIssueId === issueId) {
    throw ApiError.badRequest("Issue cannot be its own parent");
  }
  const parent = await findIssueById(parentIssueId);
  if (!parent) throw ApiError.badRequest("Parent issue not found");
  if (parent.projectId !== projectId) {
    throw ApiError.badRequest("Parent issue must be in the same project");
  }
  if (issueId) {
    const ancestors = await findAncestorIds(parentIssueId);
    if (ancestors.includes(issueId)) {
      throw ApiError.badRequest("Reparenting would create a cycle");
    }
  }
}

export async function listIssues(
  // Internal callers (e.g. circles) can narrow the result to a specific
  // set of issue ids without going through the API surface.
  q: ListIssuesQuery & { ids?: string[] },
): Promise<{
  items: IssueDTO[];
  total: number;
  page: number;
  pageSize: number;
}> {
  const extra = compileIssueQuery(q.q);
  // Default the regular issues list to kind='issue' so chat-style
  // conversation rows don't bleed into views built before they
  // existed. Callers that want conversations pass kind explicitly.
  const kind = q.kind ?? "issue";
  const { items, total } = await listIssuesPage({
    ...q,
    kind,
    ids: q.ids,
    parentIssueId: q.parentIssueId,
    topLevelOnly: q.topLevelOnly,
    extra,
  });
  const issueIds = items.map((i) => i.id);
  const [sessionsByIssue, agentDocCounts] = await Promise.all([
    findLatestAgentSessionsForIssues(issueIds),
    countAgentDocsForIssues(issueIds),
  ]);
  return {
    items: items.map((row) =>
      toIssueDTO(
        row,
        sessionsByIssue.get(row.id) ?? null,
        null,
        agentDocCounts.get(row.id) ?? 0,
      ),
    ),
    total,
    page: q.page,
    pageSize: q.pageSize,
  };
}

export async function getIssueById(id: string): Promise<IssueDTO> {
  const row = await findIssueById(id);
  if (!row) throw ApiError.notFound("Issue not found");
  const [agent, parent, agentDocCount] = await Promise.all([
    findLatestAgentSessionByIssue(id),
    row.parentIssueId ? findIssueParentRef(row.parentIssueId) : null,
    agentDocCountForIssue(id),
  ]);
  return toIssueDTO(row, agent, parent, agentDocCount);
}

// Refresh and re-broadcast an issue's snapshot. Called from the session
// pipeline when agentRunStatus or currentTask changes so the project
// issues list updates live without needing a separate stream.
export async function refreshIssueAgentSnapshot(id: string): Promise<void> {
  const row = await findIssueById(id);
  if (!row) return;
  const [agent, agentDocCount] = await Promise.all([
    findLatestAgentSessionByIssue(id),
    agentDocCountForIssue(id),
  ]);
  publishIssueEvent(row.projectId, {
    type: "issue.updated",
    issue: toIssueDTO(row, agent, null, agentDocCount),
  });
}

export async function createIssue(
  input: CreateIssueInput,
  actorId?: string,
): Promise<IssueDTO> {
  if (input.parentIssueId) {
    await assertValidParent({
      issueId: null,
      parentIssueId: input.parentIssueId,
      projectId: input.projectId,
    });
  }

  // Atomically reserve the next issue number on the parent project. This
  // both validates the project exists and serializes concurrent creates so
  // each issue gets a unique sequence number.
  const allocation = await allocateNextIssueNumber(input.projectId);
  if (!allocation) throw ApiError.notFound("Project not found");
  const issueKey = `${allocation.key}-${allocation.nextNumber}`;

  const row = await insertIssue({
    projectId: input.projectId,
    key: issueKey,
    title: input.title,
    description: input.description ?? null,
    ...(input.kind ? { kind: input.kind } : {}),
    ...(input.status ? { status: input.status } : {}),
    ...(input.priority ? { priority: input.priority } : {}),
    ...(input.typeId != null ? { typeId: input.typeId } : {}),
    ...(input.parentIssueId != null
      ? { parentIssueId: input.parentIssueId }
      : {}),
  });
  if (actorId) {
    await linkIssueDescriptionUploads(row.id, row.description, actorId);
  }
  const dto = toIssueDTO(row);
  publishIssueEvent(dto.projectId, { type: "issue.created", issue: dto });
  return dto;
}

export async function updateIssue(
  id: string,
  patch: UpdateIssueInput,
  actorId?: string,
): Promise<IssueDTO> {
  if (patch.parentIssueId !== undefined && patch.parentIssueId !== null) {
    const current = await findIssueById(id);
    if (!current) throw ApiError.notFound("Issue not found");
    await assertValidParent({
      issueId: id,
      parentIssueId: patch.parentIssueId,
      projectId: current.projectId,
    });
  }
  const row = await updateIssueRow(id, patch);
  if (!row) throw ApiError.notFound("Issue not found");
  if (actorId && patch.description !== undefined) {
    await linkIssueDescriptionUploads(row.id, row.description, actorId);
  }
  const [agent, parent, agentDocCount] = await Promise.all([
    findLatestAgentSessionByIssue(id),
    row.parentIssueId ? findIssueParentRef(row.parentIssueId) : null,
    agentDocCountForIssue(id),
  ]);
  const dto = toIssueDTO(row, agent, parent, agentDocCount);
  publishIssueEvent(dto.projectId, { type: "issue.updated", issue: dto });
  return dto;
}

// Tear down every running session and the issue's worktree without
// removing the issue row itself. Used when an issue is moved to a
// terminal status (done/cancelled) and the user opts in to reclaiming
// disk space.
export async function cleanupIssueResources(
  id: string,
): Promise<{ removedSessions: number }> {
  const issue = await findIssueById(id);
  if (!issue) throw ApiError.notFound("Issue not found");

  const sessions = await listSessionsByIssue(id);
  for (const { session } of sessions) {
    if (session.processName) {
      await getHostClient()
        .processKill(session.processName)
        .catch(() => undefined);
    }
    await deleteSessionRow(session.id).catch(() => undefined);
    publishSessionEvent(id, { type: "session.deleted", sessionId: session.id });
  }

  const project = await findProjectById(issue.projectId);
  if (project) {
    await removeIssueWorktree({
      repoPath: project.repoPath,
      issueKey: issue.key,
    }).catch(() => undefined);
  }

  return { removedSessions: sessions.length };
}

export async function deleteIssue(id: string): Promise<void> {
  const issue = await findIssueById(id);
  if (!issue) throw ApiError.notFound("Issue not found");

  // Tear down anything still running on disk before removing the row. The
  // DB cascade will clean up session rows, agent events, and logs.
  const sessions = await listSessionsByIssue(id);
  for (const { session } of sessions) {
    if (session.processName) {
      await getHostClient()
        .processKill(session.processName)
        .catch(() => undefined);
    }
  }
  const project = await findProjectById(issue.projectId);
  if (project) {
    await removeIssueWorktree({
      repoPath: project.repoPath,
      issueKey: issue.key,
    }).catch(() => undefined);
  }

  const ok = await deleteIssueRow(id);
  if (!ok) throw ApiError.notFound("Issue not found");
  publishIssueEvent(issue.projectId, { type: "issue.deleted", issueId: id });
}
