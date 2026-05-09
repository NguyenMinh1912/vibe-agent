import "server-only";

import { asc, eq, max } from "drizzle-orm";

import { db } from "@/lib/db";
import {
  issueViews,
  type IssueView,
  type NewIssueView,
} from "@/lib/db/schema/issue-views";

export async function listIssueViewsByProject(
  projectId: string,
): Promise<IssueView[]> {
  return db
    .select()
    .from(issueViews)
    .where(eq(issueViews.projectId, projectId))
    .orderBy(asc(issueViews.position), asc(issueViews.createdAt));
}

export async function findIssueViewById(
  id: string,
): Promise<IssueView | null> {
  const [row] = await db
    .select()
    .from(issueViews)
    .where(eq(issueViews.id, id))
    .limit(1);
  return row ?? null;
}

export async function nextIssueViewPosition(
  projectId: string,
): Promise<number> {
  const [row] = await db
    .select({ value: max(issueViews.position) })
    .from(issueViews)
    .where(eq(issueViews.projectId, projectId));
  return (row?.value ?? -1) + 1;
}

export async function insertIssueView(data: NewIssueView): Promise<IssueView> {
  const [row] = await db.insert(issueViews).values(data).returning();
  if (!row) throw new Error("Failed to insert issue view");
  return row;
}

export async function updateIssueView(
  id: string,
  patch: Partial<NewIssueView>,
): Promise<IssueView | null> {
  const [row] = await db
    .update(issueViews)
    .set({ ...patch, updatedAt: new Date() })
    .where(eq(issueViews.id, id))
    .returning();
  return row ?? null;
}

export async function deleteIssueView(id: string): Promise<boolean> {
  const rows = await db
    .delete(issueViews)
    .where(eq(issueViews.id, id))
    .returning({ id: issueViews.id });
  return rows.length > 0;
}
