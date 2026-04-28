import "server-only";

import type {
  InboxIssueDTO,
  ListInboxQuery,
} from "@/lib/validations/issue-schema";

import {
  type InboxIssueRow,
  listInboxIssues as listInboxIssuesRows,
} from "./inbox.repository";

function toInboxIssueDTO(row: InboxIssueRow): InboxIssueDTO {
  return {
    id: row.id,
    projectId: row.projectId,
    key: row.key,
    title: row.title,
    description: row.description,
    status: row.status,
    priority: row.priority,
    prUrl: row.prUrl,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    projectName: row.projectName,
    lastActivityAt: row.lastActivityAt.toISOString(),
    lastCommentAt: row.lastCommentAt ? row.lastCommentAt.toISOString() : null,
    lastCommentPreview: row.lastCommentPreview,
    lastCommentAuthor: row.lastCommentAuthor,
    lastCommentActorType: row.lastCommentActorType,
    commentCount: row.commentCount,
  };
}

export async function listInbox(q: ListInboxQuery): Promise<InboxIssueDTO[]> {
  const rows = await listInboxIssuesRows({ limit: q.limit });
  return rows.map(toInboxIssueDTO);
}
