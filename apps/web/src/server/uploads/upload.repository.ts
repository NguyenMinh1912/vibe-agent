import "server-only";

import { and, eq, inArray, isNull } from "drizzle-orm";

import { db } from "@/lib/db";
import {
  type NewUploadAttachment,
  type UploadAttachment,
  uploadAttachments,
} from "@/lib/db/schema/upload-attachments";

export async function insertUpload(
  data: NewUploadAttachment,
): Promise<UploadAttachment> {
  const [row] = await db.insert(uploadAttachments).values(data).returning();
  if (!row) throw new Error("Failed to insert upload");
  return row;
}

export async function findUploadById(
  id: string,
): Promise<UploadAttachment | null> {
  const [row] = await db
    .select()
    .from(uploadAttachments)
    .where(eq(uploadAttachments.id, id))
    .limit(1);
  return row ?? null;
}

export async function listUploadsByComment(
  commentId: string,
): Promise<UploadAttachment[]> {
  return db
    .select()
    .from(uploadAttachments)
    .where(eq(uploadAttachments.commentId, commentId));
}

export async function listUploadsByCommentIds(
  commentIds: string[],
): Promise<UploadAttachment[]> {
  if (commentIds.length === 0) return [];
  return db
    .select()
    .from(uploadAttachments)
    .where(inArray(uploadAttachments.commentId, commentIds));
}

// Links a set of still-unattached uploads owned by `userId` to a comment.
// Scoped to `commentId IS NULL` + owner so a caller can't steal or re-home
// another user's (or an already-linked) upload. Returns the linked rows.
export async function linkUploadsToComment(
  uploadIds: string[],
  commentId: string,
  userId: string,
): Promise<UploadAttachment[]> {
  if (uploadIds.length === 0) return [];
  return db
    .update(uploadAttachments)
    .set({ commentId })
    .where(
      and(
        inArray(uploadAttachments.id, uploadIds),
        eq(uploadAttachments.uploadedBy, userId),
        isNull(uploadAttachments.commentId),
      ),
    )
    .returning();
}

// Links a set of still-unattached uploads owned by `userId` to an issue
// (images embedded in its description). Same owner + still-unlinked scoping
// as the comment variant, so re-saving a description leaves already-linked
// uploads untouched and a foreign id is a no-op. Returns the linked rows.
export async function linkUploadsToIssue(
  uploadIds: string[],
  issueId: string,
  userId: string,
): Promise<UploadAttachment[]> {
  if (uploadIds.length === 0) return [];
  return db
    .update(uploadAttachments)
    .set({ issueId })
    .where(
      and(
        inArray(uploadAttachments.id, uploadIds),
        eq(uploadAttachments.uploadedBy, userId),
        isNull(uploadAttachments.commentId),
        isNull(uploadAttachments.issueId),
      ),
    )
    .returning();
}
