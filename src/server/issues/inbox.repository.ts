import "server-only";

import { and, eq, inArray, notInArray, sql } from "drizzle-orm";

import { db } from "@/lib/db";
import { agents } from "@/lib/db/schema/agents";
import { comments } from "@/lib/db/schema/comments";
import { issues, type Issue } from "@/lib/db/schema/issues";
import { projects } from "@/lib/db/schema/projects";
import { users } from "@/lib/db/schema/users";

export type InboxIssueRow = Issue & {
  projectName: string;
  lastActivityAt: Date;
  lastCommentAt: Date | null;
  lastCommentPreview: string | null;
  lastCommentAuthor: string | null;
  lastCommentActorType: "user" | "agent" | null;
  commentCount: number;
};

// Returns active issues (status not done/cancelled) joined with their
// project and a snapshot of the most recent comment, sorted by latest
// activity first. Used to drive the Inbox page.
export async function listInboxIssues({
  limit,
}: { limit: number }): Promise<InboxIssueRow[]> {
  const issueRows = await db
    .select({
      issue: issues,
      projectName: projects.name,
    })
    .from(issues)
    .innerJoin(projects, eq(issues.projectId, projects.id))
    .where(notInArray(issues.status, ["done", "cancelled"]));

  if (issueRows.length === 0) return [];

  const issueIds = issueRows.map((r) => r.issue.id);

  // Per-issue stats: total count + timestamp of the most recent comment.
  const stats = await db
    .select({
      issueId: comments.issueId,
      count: sql<number>`count(*)::int`.as("count"),
      lastAt: sql<Date>`max(${comments.createdAt})`.as("last_at"),
    })
    .from(comments)
    .where(inArray(comments.issueId, issueIds))
    .groupBy(comments.issueId);

  const statsByIssue = new Map(stats.map((s) => [s.issueId, s]));

  // Fetch only the latest comment per issue by matching the (issueId,
  // createdAt) tuple against each issue's max — bounded to one row per
  // issue regardless of how many comments exist.
  const latestRows = stats.length === 0
    ? []
    : await db
        .select({
          issueId: comments.issueId,
          content: comments.content,
          actorType: comments.actorType,
          createdAt: comments.createdAt,
          userName: users.name,
          agentName: agents.name,
        })
        .from(comments)
        .leftJoin(users, eq(comments.authorId, users.id))
        .leftJoin(agents, eq(comments.agentId, agents.id))
        .where(
          and(
            inArray(comments.issueId, issueIds),
            sql`(${comments.issueId}, ${comments.createdAt}) IN (${sql.join(
              stats.map(
                (s) => sql`(${s.issueId}::uuid, ${s.lastAt}::timestamp)`,
              ),
              sql`, `,
            )})`,
          ),
        );

  const latestByIssue = new Map<string, (typeof latestRows)[number]>();
  for (const row of latestRows) {
    // Defensive: if two comments share the same exact timestamp (rare), keep
    // whichever sorts first by createdAt desc.
    const existing = latestByIssue.get(row.issueId);
    if (!existing || row.createdAt > existing.createdAt) {
      latestByIssue.set(row.issueId, row);
    }
  }

  const out: InboxIssueRow[] = issueRows.map(({ issue, projectName }) => {
    const stat = statsByIssue.get(issue.id);
    const latest = latestByIssue.get(issue.id);
    const lastCommentAt = stat?.lastAt ? new Date(stat.lastAt) : null;
    return {
      ...issue,
      projectName,
      lastActivityAt: lastCommentAt ?? issue.updatedAt,
      lastCommentAt,
      lastCommentPreview: latest?.content ?? null,
      lastCommentAuthor:
        latest?.actorType === "agent"
          ? latest.agentName ?? "Agent"
          : latest?.userName ?? null,
      lastCommentActorType: latest?.actorType ?? null,
      commentCount: stat?.count ?? 0,
    };
  });

  out.sort((a, b) => b.lastActivityAt.getTime() - a.lastActivityAt.getTime());
  return out.slice(0, limit);
}
