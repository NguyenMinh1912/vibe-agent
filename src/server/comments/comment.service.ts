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
  type CommentWithAuthor,
  deleteCommentRow,
  findCommentById,
  findCommentWithAuthorById,
  insertComment,
  listCommentsByIssue,
  updateCommentRow,
} from "./comment.repository";

function toCommentDTO(row: CommentWithAuthor): CommentDTO {
  return {
    id: row.id,
    issueId: row.issueId,
    parentId: row.parentId,
    content: row.content,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    author: {
      id: row.author.id,
      name: row.author.name,
      email: row.author.email,
    },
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

  if (input.parentId) {
    const parent = await findCommentById(input.parentId);
    if (!parent || parent.issueId !== issueId) {
      throw ApiError.notFound("Parent comment not found");
    }
    if (parent.parentId !== null) {
      throw ApiError.unprocessable("Cannot reply to a reply");
    }
  }

  const inserted = await insertComment({
    issueId,
    authorId,
    parentId: input.parentId ?? null,
    content: input.content,
  });
  const withAuthor = await findCommentWithAuthorById(inserted.id);
  if (!withAuthor) throw ApiError.internal("Comment vanished after insert");
  return toCommentDTO(withAuthor);
}

export async function updateComment(
  id: string,
  userId: string,
  input: UpdateCommentInput,
): Promise<CommentDTO> {
  const existing = await findCommentById(id);
  if (!existing) throw ApiError.notFound("Comment not found");
  if (existing.authorId !== userId) {
    throw ApiError.forbidden("You can only edit your own comments");
  }
  const updated = await updateCommentRow(id, { content: input.content });
  if (!updated) throw ApiError.notFound("Comment not found");
  const withAuthor = await findCommentWithAuthorById(updated.id);
  if (!withAuthor) throw ApiError.internal("Comment vanished after update");
  return toCommentDTO(withAuthor);
}

export async function deleteComment(
  id: string,
  userId: string,
  role: UserRole,
): Promise<void> {
  const existing = await findCommentById(id);
  if (!existing) throw ApiError.notFound("Comment not found");
  if (existing.authorId !== userId && role !== "admin") {
    throw ApiError.forbidden("You can only delete your own comments");
  }
  const ok = await deleteCommentRow(id);
  if (!ok) throw ApiError.notFound("Comment not found");
}
