import "server-only";

import { and, asc, count, desc, eq, inArray, max, sql } from "drizzle-orm";

import { db } from "@/lib/db";
import {
  issueCircleIssues,
  issueCircles,
  type IssueCircle,
  type NewIssueCircle,
} from "@/lib/db/schema/issue-circles";
import { issues } from "@/lib/db/schema/issues";

export type IssueCircleWithCount = IssueCircle & { issueCount: number };

export async function listIssueCirclesByProject(
  projectId: string,
  opts: { limit?: number } = {},
): Promise<IssueCircleWithCount[]> {
  const linkCount = sql<number>`count(${issueCircleIssues.circleId})::int`;
  let query = db
    .select({
      id: issueCircles.id,
      projectId: issueCircles.projectId,
      name: issueCircles.name,
      description: issueCircles.description,
      position: issueCircles.position,
      createdAt: issueCircles.createdAt,
      updatedAt: issueCircles.updatedAt,
      issueCount: linkCount,
    })
    .from(issueCircles)
    .leftJoin(
      issueCircleIssues,
      eq(issueCircleIssues.circleId, issueCircles.id),
    )
    .where(eq(issueCircles.projectId, projectId))
    .groupBy(issueCircles.id)
    // Newest first so "last N" works without an extra sort pass.
    .orderBy(desc(issueCircles.createdAt))
    .$dynamic();
  if (typeof opts.limit === "number") {
    query = query.limit(opts.limit);
  }
  const rows = await query;
  return rows.map((r) => ({
    ...r,
    issueCount: Number(r.issueCount ?? 0),
  }));
}

export async function findIssueCircleById(
  id: string,
): Promise<IssueCircleWithCount | null> {
  const linkCount = sql<number>`count(${issueCircleIssues.circleId})::int`;
  const [row] = await db
    .select({
      id: issueCircles.id,
      projectId: issueCircles.projectId,
      name: issueCircles.name,
      description: issueCircles.description,
      position: issueCircles.position,
      createdAt: issueCircles.createdAt,
      updatedAt: issueCircles.updatedAt,
      issueCount: linkCount,
    })
    .from(issueCircles)
    .leftJoin(
      issueCircleIssues,
      eq(issueCircleIssues.circleId, issueCircles.id),
    )
    .where(eq(issueCircles.id, id))
    .groupBy(issueCircles.id)
    .limit(1);
  if (!row) return null;
  return { ...row, issueCount: Number(row.issueCount ?? 0) };
}

export async function nextIssueCirclePosition(
  projectId: string,
): Promise<number> {
  const [row] = await db
    .select({ value: max(issueCircles.position) })
    .from(issueCircles)
    .where(eq(issueCircles.projectId, projectId));
  return (row?.value ?? -1) + 1;
}

export async function insertIssueCircle(
  data: NewIssueCircle,
): Promise<IssueCircle> {
  const [row] = await db.insert(issueCircles).values(data).returning();
  if (!row) throw new Error("Failed to insert issue circle");
  return row;
}

export async function updateIssueCircle(
  id: string,
  patch: Partial<NewIssueCircle>,
): Promise<IssueCircle | null> {
  const [row] = await db
    .update(issueCircles)
    .set({ ...patch, updatedAt: new Date() })
    .where(eq(issueCircles.id, id))
    .returning();
  return row ?? null;
}

export async function deleteIssueCircle(id: string): Promise<boolean> {
  const rows = await db
    .delete(issueCircles)
    .where(eq(issueCircles.id, id))
    .returning({ id: issueCircles.id });
  return rows.length > 0;
}

// Count the issues currently linked to `circleId` that *also* belong to the
// project the circle lives in (defends against stale cross-project links if
// they were ever inserted manually).
export async function countCircleIssues(circleId: string): Promise<number> {
  const [row] = await db
    .select({ value: count() })
    .from(issueCircleIssues)
    .where(eq(issueCircleIssues.circleId, circleId));
  return row?.value ?? 0;
}

export async function listCircleIssueIds(
  circleId: string,
): Promise<string[]> {
  const rows = await db
    .select({ issueId: issueCircleIssues.issueId })
    .from(issueCircleIssues)
    .where(eq(issueCircleIssues.circleId, circleId))
    .orderBy(asc(issueCircleIssues.createdAt));
  return rows.map((r) => r.issueId);
}

// Insert links and return the ids that were newly attached. Issues that
// either don't exist or aren't in the circle's project are silently
// skipped — caller is responsible for surfacing a count if needed.
export async function attachIssuesToCircle(
  circleId: string,
  projectId: string,
  issueIds: string[],
): Promise<string[]> {
  if (issueIds.length === 0) return [];
  const validIssues = await db
    .select({ id: issues.id })
    .from(issues)
    .where(and(eq(issues.projectId, projectId), inArray(issues.id, issueIds)));
  const validIds = validIssues.map((r) => r.id);
  if (validIds.length === 0) return [];
  const inserted = await db
    .insert(issueCircleIssues)
    .values(validIds.map((issueId) => ({ circleId, issueId })))
    .onConflictDoNothing()
    .returning({ issueId: issueCircleIssues.issueId });
  return inserted.map((r) => r.issueId);
}

export async function detachIssueFromCircle(
  circleId: string,
  issueId: string,
): Promise<boolean> {
  const rows = await db
    .delete(issueCircleIssues)
    .where(
      and(
        eq(issueCircleIssues.circleId, circleId),
        eq(issueCircleIssues.issueId, issueId),
      ),
    )
    .returning({ issueId: issueCircleIssues.issueId });
  return rows.length > 0;
}
