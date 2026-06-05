import { z } from "zod";

import type { AgentRunStatus } from "./session-schema";
import type { UploadDTO } from "./upload-schema";

export const CreateCommentSchema = z
  .object({
    // May be empty when the comment carries image attachments only.
    content: z.string().trim().max(5000).default(""),
    parentId: z.string().uuid().optional(),
    // Ids of uploads (created via POST /api/v1/uploads) to attach to this
    // comment. Linked to the comment on create.
    attachmentIds: z.array(z.string().uuid()).max(10).optional(),
  })
  .refine((v) => v.content.length > 0 || (v.attachmentIds?.length ?? 0) > 0, {
    message: "Comment cannot be empty",
    path: ["content"],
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

// Discriminator for renderer-side behavior. Default plain comments use
// "comment"; specialised payload types (like agent_question_comment)
// signal the UI to swap in an interactive widget driven by `data`.
export type CommentType = "comment" | "agent_question_comment";

export type CommentAuthorDTO = {
  type: CommentActorType;
  id: string;
  name: string;
  email: string | null;
  icon: string | null;
};

export type CommentDTO = {
  id: string;
  issueId: string;
  parentId: string | null;
  // For agent comments: the session that produced them. For user replies
  // to an agent comment: the session the reply was forwarded to. Null
  // otherwise.
  sessionId: string | null;
  // Live agent run status of the linked session, snapshotted at fetch
  // time. Null when there is no session or its row was deleted.
  sessionStatus: AgentRunStatus | null;
  content: string;
  // Optional JSON-encoded payload whose shape depends on `type`. The
  // server stores it as text; clients JSON.parse defensively.
  data: string | null;
  createdAt: string;
  updatedAt: string;
  actorType: CommentActorType;
  type: CommentType;
  author: CommentAuthorDTO;
  // Image uploads attached to this comment (empty for most comments).
  attachments: UploadDTO[];
};
