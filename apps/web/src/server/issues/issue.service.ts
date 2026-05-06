import "server-only";

import { ApiError } from "@/lib/api";
import type { Issue } from "@/lib/db/schema/issues";
import type { Session } from "@/lib/db/schema/sessions";
import type {
  CreateIssueInput,
  IssueAgentSnapshot,
  IssueDTO,
  ListIssuesQuery,
  UpdateIssueInput,
} from "@/lib/validations/issue-schema";
import type { AgentRunStatus } from "@/lib/validations/session-schema";
import {
  allocateNextIssueNumber,
  findProjectById,
} from "@/server/projects/project.repository";
import { publishSessionEvent } from "@/server/sessions/session.events";
import {
  deleteSession as deleteSessionRow,
  findLatestAgentSessionByIssue,
  listSessionsByIssue,
} from "@/server/sessions/session.repository";
import { tmuxKillSession } from "@/server/sessions/tmux";
import { removeIssueWorktree } from "@/server/sessions/worktree";

import { publishIssueEvent } from "./issue.events";
import {
  deleteIssue as deleteIssueRow,
  findIssueById,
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
    updatedAt: s.updatedAt.toISOString(),
  };
}

function toIssueDTO(row: Issue, agent: Session | null = null): IssueDTO {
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
    prUrl: row.prUrl,
    agent: agent ? sessionToAgentSnapshot(agent) : null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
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
    extra,
  });
  const sessionsByIssue = await findLatestAgentSessionsForIssues(
    items.map((i) => i.id),
  );
  return {
    items: items.map((row) => toIssueDTO(row, sessionsByIssue.get(row.id) ?? null)),
    total,
    page: q.page,
    pageSize: q.pageSize,
  };
}

export async function getIssueById(id: string): Promise<IssueDTO> {
  const row = await findIssueById(id);
  if (!row) throw ApiError.notFound("Issue not found");
  const agent = await findLatestAgentSessionByIssue(id);
  return toIssueDTO(row, agent);
}

// Refresh and re-broadcast an issue's snapshot. Called from the session
// pipeline when agentRunStatus or currentTask changes so the project
// issues list updates live without needing a separate stream.
export async function refreshIssueAgentSnapshot(id: string): Promise<void> {
  const row = await findIssueById(id);
  if (!row) return;
  if (row.kind !== "issue") return;
  const agent = await findLatestAgentSessionByIssue(id);
  publishIssueEvent(row.projectId, {
    type: "issue.updated",
    issue: toIssueDTO(row, agent),
  });
}

export async function createIssue(
  input: CreateIssueInput,
): Promise<IssueDTO> {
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
  });
  const dto = toIssueDTO(row);
  // Conversation rows don't belong on the project issue stream — they
  // surface in the chat tab and have no meaning for the kanban/list
  // consumers that subscribe here.
  if (dto.kind === "issue") {
    publishIssueEvent(dto.projectId, { type: "issue.created", issue: dto });
  }
  return dto;
}

export async function updateIssue(
  id: string,
  patch: UpdateIssueInput,
): Promise<IssueDTO> {
  const row = await updateIssueRow(id, patch);
  if (!row) throw ApiError.notFound("Issue not found");
  const agent = await findLatestAgentSessionByIssue(id);
  const dto = toIssueDTO(row, agent);
  if (dto.kind === "issue") {
    publishIssueEvent(dto.projectId, { type: "issue.updated", issue: dto });
  }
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
  for (const s of sessions) {
    if (s.tmuxSessionName) {
      await tmuxKillSession(s.tmuxSessionName).catch(() => undefined);
    }
    await deleteSessionRow(s.id).catch(() => undefined);
    publishSessionEvent(id, { type: "session.deleted", sessionId: s.id });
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
  for (const s of sessions) {
    if (s.tmuxSessionName) {
      await tmuxKillSession(s.tmuxSessionName).catch(() => undefined);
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
  if (issue.kind === "issue") {
    publishIssueEvent(issue.projectId, { type: "issue.deleted", issueId: id });
  }
}
