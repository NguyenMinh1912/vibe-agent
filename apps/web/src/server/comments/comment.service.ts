import "server-only";

import { ApiError } from "@/lib/api";
import type { UserRole } from "@/server/auth/session";
import type {
  CommentDTO,
  CreateCommentInput,
  UpdateCommentInput,
} from "@/lib/validations/comment-schema";
import { findIssueById } from "@/server/issues/issue.repository";
import {
  getAttachmentsByCommentIds,
  getCommentAttachments,
  linkCommentUploads,
} from "@/server/uploads";
import type { UploadDTO } from "@/lib/validations/upload-schema";

import {
  type CommentWithAuthor,
  deleteCommentRow,
  findCommentById,
  findCommentWithAuthorById,
  insertComment,
  listCommentsByIssue,
  updateCommentRow,
} from "./comment.repository";
import {
  publishCommentEvent,
  type CommentCreatedContext,
} from "./comment.events";

const PROCESSING_ACK = "Got it — processing your message…";

function toCommentDTO(
  row: CommentWithAuthor,
  attachments: UploadDTO[] = [],
): CommentDTO {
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
    data: row.data,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    actorType: row.actorType,
    type: row.type,
    author,
    attachments,
  };
}

export async function listIssueComments(
  issueId: string,
): Promise<CommentDTO[]> {
  const issue = await findIssueById(issueId);
  if (!issue) throw ApiError.notFound("Issue not found");
  const rows = await listCommentsByIssue(issueId);
  const attachmentsByComment = await getAttachmentsByCommentIds(
    rows.map((r) => r.id),
  );
  return rows.map((row) =>
    toCommentDTO(row, attachmentsByComment.get(row.id) ?? []),
  );
}

export async function getCommentById(id: string): Promise<CommentDTO> {
  const row = await findCommentWithAuthorById(id);
  if (!row) throw ApiError.notFound("Comment not found");
  return toCommentDTO(row, await getCommentAttachments(id));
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

  // Attach any uploads the composer staged (paste/drop images). Linking is
  // owner-scoped and only affects still-unlinked rows, so a bad id is a
  // no-op rather than an error.
  if (input.attachmentIds && input.attachmentIds.length > 0) {
    await linkCommentUploads(input.attachmentIds, inserted.id, authorId);
  }

  const withAuthor = await findCommentWithAuthorById(inserted.id);
  if (!withAuthor) throw ApiError.internal("Comment vanished after insert");
  const dto = toCommentDTO(withAuthor, await getCommentAttachments(inserted.id));
  publishCommentEvent(issueId, {
    type: "comment.created",
    comment: dto,
    context: buildContext(issue, dto.content),
  });
  return dto;
}

export async function createAgentIssueComment(
  issueId: string,
  agentId: string | null,
  sessionId: string | null,
  content: string,
  parentId: string | null = null,
  options: {
    type?: "comment" | "agent_question_comment";
    data?: string | null;
  } = {},
): Promise<CommentDTO> {
  const inserted = await insertComment({
    issueId,
    actorType: "agent",
    type: options.type ?? "comment",
    authorId: null,
    agentId,
    sessionId,
    parentId,
    content,
    data: options.data ?? null,
  });
  const withAuthor = await findCommentWithAuthorById(inserted.id);
  if (!withAuthor) throw new Error("Agent comment vanished after insert");
  const dto = toCommentDTO(withAuthor);
  const issue = await findIssueById(issueId);
  if (!issue) throw new Error("Issue vanished while posting agent comment");
  publishCommentEvent(issueId, {
    type: "comment.created",
    comment: dto,
    context: buildContext(issue, content),
  });
  return dto;
}

function buildContext(
  issue: {
    projectId: string;
    key: string;
    title: string;
    kind: "issue" | "conversation";
  },
  content: string,
): CommentCreatedContext {
  return {
    projectId: issue.projectId,
    issueKey: issue.key,
    issueTitle: issue.title,
    issueKind: issue.kind,
    isProcessingAck: content === PROCESSING_ACK,
  };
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
  const dto = toCommentDTO(withAuthor, await getCommentAttachments(updated.id));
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
