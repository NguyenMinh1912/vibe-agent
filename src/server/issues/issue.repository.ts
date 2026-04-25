import "server-only";

import { and, count, desc, eq, type SQL } from "drizzle-orm";

import { db } from "@/lib/db";
import {
  issues,
  type Issue,
  type NewIssue,
} from "@/lib/db/schema/issues";
import type { IssuePriority, IssueStatus } from "@/lib/validations/issue-schema";

export async function listIssuesPage({
  projectId,
  page,
  pageSize,
  status,
  priority,
}: {
  projectId: string;
  page: number;
  pageSize: number;
  status?: IssueStatus;
  priority?: IssuePriority;
}): Promise<{ items: Issue[]; total: number }> {
  const filters: SQL[] = [eq(issues.projectId, projectId)];
  if (status) filters.push(eq(issues.status, status));
  if (priority) filters.push(eq(issues.priority, priority));
  const where = filters.length === 1 ? filters[0] : and(...filters);

  const offset = (page - 1) * pageSize;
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

export async function updateIssueById(
  id: string,
  patch: Partial<Pick<Issue, "title" | "description" | "status" | "priority">>,
): Promise<Issue | null> {
  const [row] = await db
    .update(issues)
    .set({ ...patch, updatedAt: new Date() })
    .where(eq(issues.id, id))
    .returning();
  return row ?? null;
}

export async function deleteIssueById(id: string): Promise<boolean> {
  const rows = await db
    .delete(issues)
    .where(eq(issues.id, id))
    .returning({ id: issues.id });
  return rows.length > 0;
}
