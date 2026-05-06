import "server-only";

import { ApiError } from "@/lib/api";
import type { UserRole } from "@/server/auth/session";
import type {
  CommentDTO,
  CreateCommentInput,
  UpdateCommentInput,
} from "@/lib/validations/comment-schema";
import { findIssueById } from "@/server/issues/issue.repository";
import { createNotification } from "@/server/notifications";

import {
  type CommentWithAuthor,
  deleteCommentRow,
  findCommentById,
  findCommentWithAuthorById,
  insertComment,
  listCommentsByIssue,
  listIssueParticipantUserIds,
  updateCommentRow,
} from "./comment.repository";
import { publishCommentEvent } from "./comment.events";

const PROCESSING_ACK = "Got it — processing your message…";

function toCommentDTO(row: CommentWithAuthor): CommentDTO {
  const author: CommentDTO["author"] =
    row.actorType === "agent"
      ? {
          type: "agent",
          id: row.agent?.id ?? row.agentId ?? "unknown",
          name: row.agent?.name ?? "Agent",
          email: null,
          icon: row.agent?.icon ?? null,
        }
      : {
          type: "user",
          id: row.user?.id ?? row.authorId ?? "unknown",
          name: row.user?.name ?? "Unknown user",
          email: row.user?.email ?? null,
          icon: null,
        };

  return {
    id: row.id,
    issueId: row.issueId,
    parentId: row.parentId,
    sessionId: row.sessionId,
    sessionStatus: row.sessionStatus,
    content: row.content,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    actorType: row.actorType,
    author,
  };
}

export async function listIssueComments(
  issueId: string,
): Promise<CommentDTO[]> {
  const issue = await findIssueById(issueId);
  if (!issue) throw ApiError.notFound("Issue not found");
  const rows = await listCommentsByIssue(issueId);
  return rows.map(toCommentDTO);
}

export async function createIssueComment(
  issueId: string,
  authorId: string,
  input: CreateCommentInput,
): Promise<CommentDTO> {
  const issue = await findIssueById(issueId);
  if (!issue) throw ApiError.notFound("Issue not found");

  // If the reply targets an agent comment, inherit the session_id so the
  // API layer can forward this comment back into the same Claude Code
  // session. Plain user-to-user replies leave session_id null.
  let sessionId: string | null = null;
  if (input.parentId) {
    const parent = await findCommentById(input.parentId);
    if (!parent || parent.issueId !== issueId) {
      throw ApiError.notFound("Parent comment not found");
    }
    if (parent.actorType === "agent") {
      sessionId = parent.sessionId;
    }
  }

  const inserted = await insertComment({
    issueId,
    actorType: "user",
    authorId,
    sessionId,
    parentId: input.parentId ?? null,
    content: input.content,
  });
  const withAuthor = await findCommentWithAuthorById(inserted.id);
  if (!withAuthor) throw ApiError.internal("Comment vanished after insert");
  const dto = toCommentDTO(withAuthor);
  publishCommentEvent(issueId, { type: "comment.created", comment: dto });
  void notifyOnComment(dto, issue.projectId, "user", authorId).catch((err) =>
    console.error("Failed to dispatch comment notification", err),
  );
  return dto;
}

export async function createAgentIssueComment(
  issueId: string,
  agentId: string | null,
  sessionId: string | null,
  content: string,
  parentId: string | null = null,
): Promise<CommentDTO> {
  const inserted = await insertComment({
    issueId,
    actorType: "agent",
    authorId: null,
    agentId,
    sessionId,
    parentId,
    content,
  });
  const withAuthor = await findCommentWithAuthorById(inserted.id);
  if (!withAuthor) throw new Error("Agent comment vanished after insert");
  const dto = toCommentDTO(withAuthor);
  publishCommentEvent(issueId, { type: "comment.created", comment: dto });
  // Skip the per-comment notification for the lightweight processing
  // ack so users aren't pinged for every "Got it…" placeholder. The
  // agent's actual reply still triggers a notification once the run
  // produces real output.
  if (!isProcessingAck(content)) {
    const issue = await findIssueById(issueId);
    if (issue) {
      void notifyOnComment(dto, issue.projectId, "agent", null).catch((err) =>
        console.error("Failed to dispatch agent comment notification", err),
      );
    }
  }
  return dto;
}

function isProcessingAck(content: string): boolean {
  return content === PROCESSING_ACK;
}

function buildSnippet(content: string): string {
  const trimmed = content.trim().replace(/\s+/g, " ");
  return trimmed.length > 200 ? `${trimmed.slice(0, 197)}…` : trimmed;
}

async function notifyOnComment(
  comment: CommentDTO,
  projectId: string,
  actorType: "user" | "agent",
  actorId: string | null,
): Promise<void> {
  const recipients = await listIssueParticipantUserIds(comment.issueId);
  if (recipients.length === 0) return;
  const issue = await findIssueById(comment.issueId);
  await createNotification({
    type: "comment_created",
    actorType,
    actorId,
    subjectType: "comment",
    subjectId: comment.id,
    projectId,
    payload: {
      issueId: comment.issueId,
      issueKey: issue?.key,
      issueTitle: issue?.title,
      commentId: comment.id,
      snippet: buildSnippet(comment.content),
      agentName: actorType === "agent" ? comment.author.name : undefined,
      agentIcon:
        actorType === "agent" ? comment.author.icon ?? null : undefined,
    },
    recipientUserIds: recipients,
  });
}

// Posts a quick agent acknowledgment so the user sees immediate feedback
// that their reply/mention was received before the agent run produces
// any real output. Failures are swallowed: the dispatch already happened.
export async function postAgentProcessingAck(
  issueId: string,
  parentCommentId: string,
  agentId: string | null,
  sessionId: string | null,
): Promise<void> {
  try {
    await createAgentIssueComment(
      issueId,
      agentId,
      sessionId,
      PROCESSING_ACK,
      parentCommentId,
    );
  } catch (err) {
    console.error("Failed to post agent processing ack", err);
  }
}

export async function updateComment(
  id: string,
  userId: string,
  input: UpdateCommentInput,
): Promise<CommentDTO> {
  const existing = await findCommentById(id);
  if (!existing) throw ApiError.notFound("Comment not found");
  if (existing.actorType !== "user" || existing.authorId !== userId) {
    throw ApiError.forbidden("You can only edit your own comments");
  }
  const updated = await updateCommentRow(id, { content: input.content });
  if (!updated) throw ApiError.notFound("Comment not found");
  const withAuthor = await findCommentWithAuthorById(updated.id);
  if (!withAuthor) throw ApiError.internal("Comment vanished after update");
  const dto = toCommentDTO(withAuthor);
  publishCommentEvent(existing.issueId, {
    type: "comment.updated",
    comment: dto,
  });
  return dto;
}

export async function deleteComment(
  id: string,
  userId: string,
  role: UserRole,
): Promise<void> {
  const existing = await findCommentById(id);
  if (!existing) throw ApiError.notFound("Comment not found");
  const isOwnUserComment =
    existing.actorType === "user" && existing.authorId === userId;
  if (!isOwnUserComment && role !== "admin") {
    throw ApiError.forbidden("You can only delete your own comments");
  }
  const ok = await deleteCommentRow(id);
  if (!ok) throw ApiError.notFound("Comment not found");
  publishCommentEvent(existing.issueId, {
    type: "comment.deleted",
    commentId: id,
  });
}
