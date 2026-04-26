import { z } from "zod";

export const CreateCommentSchema = z.object({
  content: z
    .string()
    .trim()
    .min(1, { message: "Comment cannot be empty" })
    .max(5000),
  parentId: z.string().uuid().optional(),
});
export type CreateCommentInput = z.infer<typeof CreateCommentSchema>;

export const UpdateCommentSchema = z.object({
  content: z
    .string()
    .trim()
    .min(1, { message: "Comment cannot be empty" })
    .max(5000),
});
export type UpdateCommentInput = z.infer<typeof UpdateCommentSchema>;

export type CommentActorType = "user" | "agent";

export type CommentAuthorDTO = {
  type: CommentActorType;
  id: string;
  name: string;
  email: string | null;
};

export type CommentDTO = {
  id: string;
  issueId: string;
  parentId: string | null;
  // For agent comments: the session that produced them. For user replies
  // to an agent comment: the session the reply was forwarded to. Null
  // otherwise.
  sessionId: string | null;
  content: string;
  createdAt: string;
  updatedAt: string;
  actorType: CommentActorType;
  author: CommentAuthorDTO;
};
