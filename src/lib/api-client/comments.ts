import type {
  CommentDTO,
  CreateCommentInput,
  UpdateCommentInput,
} from "@/lib/validations/comment-schema";

import { apiFetch } from "./fetch";

export function listCommentsRequest(issueId: string): Promise<CommentDTO[]> {
  return apiFetch<CommentDTO[]>(`/api/v1/issues/${issueId}/comments`, {
    method: "GET",
  });
}

export function createCommentRequest(
  issueId: string,
  input: CreateCommentInput,
): Promise<CommentDTO> {
  return apiFetch<CommentDTO>(`/api/v1/issues/${issueId}/comments`, {
    method: "POST",
    json: input,
  });
}

export function updateCommentRequest(
  commentId: string,
  input: UpdateCommentInput,
): Promise<CommentDTO> {
  return apiFetch<CommentDTO>(`/api/v1/comments/${commentId}`, {
    method: "PATCH",
    json: input,
  });
}

export function deleteCommentRequest(commentId: string): Promise<void> {
  return apiFetch<void>(`/api/v1/comments/${commentId}`, { method: "DELETE" });
}
