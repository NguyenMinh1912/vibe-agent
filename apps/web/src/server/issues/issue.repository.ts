import "server-only";

import {
  and,
  count,
  desc,
  eq,
  inArray,
  isNull,
  type SQL,
  sql,
} from "drizzle-orm";

import { db } from "@/lib/db";
import { issues, type Issue, type NewIssue } from "@/lib/db/schema/issues";
import { sessions, type Session } from "@/lib/db/schema/sessions";
import type {
  IssueKind,
  IssuePriority,
  IssueStatus,
} from "@/lib/validations/issue-schema";

export async function listIssuesPage({
  projectId,
  page,
  pageSize,
  status,
  priority,
  kind,
  ids,
  parentIssueId,
  topLevelOnly,
  extra,
}: {
  projectId: string;
  page: number;
  pageSize: number;
  status?: IssueStatus | IssueStatus[];
  priority?: IssuePriority;
  kind?: IssueKind;
  // When set, restrict the listing to these issue ids. An empty array
  // forces a zero-result page without round-tripping to Postgres.
  ids?: string[];
  // List only children of this issue. Wins over `topLevelOnly`.
  parentIssueId?: string;
  // List only issues with no parent.
  topLevelOnly?: boolean;
  // Optional extra where clause (e.g. compiled from a JQL search string)
  // AND-ed onto the standard filters.
  extra?: SQL;
}): Promise<{ items: Issue[]; total: number }> {
  if (ids && ids.length === 0) return { items: [], total: 0 };
  const offset = (page - 1) * pageSize;
  const filters: SQL[] = [eq(issues.projectId, projectId)];
  if (status) {
    const statusList = Array.isArray(status) ? status : [status];
    if (statusList.length === 1) {
      filters.push(eq(issues.status, statusList[0]));
    } else if (statusList.length > 1) {
      filters.push(inArray(issues.status, statusList));
    }
  }
  if (priority) filters.push(eq(issues.priority, priority));
  if (kind) filters.push(eq(issues.kind, kind));
  if (ids && ids.length > 0) filters.push(inArray(issues.id, ids));
  if (parentIssueId) {
    filters.push(eq(issues.parentIssueId, parentIssueId));
  } else if (topLevelOnly) {
    filters.push(isNull(issues.parentIssueId));
  }
  if (extra) filters.push(extra);
  const where = filters.length === 1 ? filters[0] : and(...filters);

  const [items, totalRows] = await Promise.all([
    db
      .select()
      .from(issues)
      .where(where)
      .orderBy(desc(issues.createdAt))
      .limit(pageSize)
      .offset(offset),
    db.select({ value: count() }).from(issues).where(where),
  ]);
  return { items, total: totalRows[0]?.value ?? 0 };
}

// Most recently updated agent session per issue. Used to enrich the
// issue list with a live agent status badge + current task, without
// pulling the full session history.
export async function findLatestAgentSessionsForIssues(
  issueIds: string[],
): Promise<Map<string, Session>> {
  const out = new Map<string, Session>();
  if (issueIds.length === 0) return out;
  const rows = await db
    .select()
    .from(sessions)
    .where(
      and(eq(sessions.kind, "agent"), inArray(sessions.issueId, issueIds)),
    )
    .orderBy(desc(sessions.updatedAt));
  for (const row of rows) {
    if (!out.has(row.issueId)) out.set(row.issueId, row);
  }
  return out;
}

export async function findIssueById(id: string): Promise<Issue | null> {
  const [row] = await db
    .select()
    .from(issues)
    .where(eq(issues.id, id))
    .limit(1);
  return row ?? null;
}

export async function insertIssue(data: NewIssue): Promise<Issue> {
  const [row] = await db.insert(issues).values(data).returning();
  if (!row) throw new Error("Failed to insert issue");
  return row;
}

export async function updateIssue(
  id: string,
  patch: Partial<NewIssue>,
): Promise<Issue | null> {
  const [row] = await db
    .update(issues)
    .set({ ...patch, updatedAt: new Date() })
    .where(eq(issues.id, id))
    .returning();
  return row ?? null;
}

export async function deleteIssue(id: string): Promise<boolean> {
  const rows = await db
    .delete(issues)
    .where(eq(issues.id, id))
    .returning({ id: issues.id });
  return rows.length > 0;
}

// Walk parent links from `startId` upward and return every ancestor id
// (immediate parent first). A depth cap guards against pathological data
// that already forms a cycle. Used by `assertValidParent` to forbid cycles
// when reparenting.
export async function findAncestorIds(startId: string): Promise<string[]> {
  const rows = await db.execute<{ id: string }>(sql`
    WITH RECURSIVE ancestors AS (
      SELECT id, parent_issue_id, 1 AS depth
      FROM ${issues}
      WHERE id = ${startId}
      UNION ALL
      SELECT i.id, i.parent_issue_id, a.depth + 1
      FROM ${issues} i
      JOIN ancestors a ON i.id = a.parent_issue_id
      WHERE a.depth < 100
    )
    SELECT id FROM ancestors WHERE id <> ${startId}
  `);
  return Array.from(rows, (r) => r.id);
}

// Compact projection used by the detail page to render the "parent →"
// breadcrumb without joining on every list query.
export async function findIssueParentRef(
  parentId: string,
): Promise<{ id: string; key: string; title: string } | null> {
  const [row] = await db
    .select({ id: issues.id, key: issues.key, title: issues.title })
    .from(issues)
    .where(eq(issues.id, parentId))
    .limit(1);
  return row ?? null;
}
