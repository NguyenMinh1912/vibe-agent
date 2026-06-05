import { integer, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";

import { comments } from "./comments";
import { issues } from "./issues";
import { users } from "./users";

// User-uploaded files (pasted/dropped images on comments and issue
// descriptions). The canonical bytes live on the web app's local filesystem
// under VIBE_UPLOADS_DIR, keyed by `storageKey`. A row is created at upload
// time (while the comment/description is still being composed) with a null
// `commentId`/`issueId`, then linked to its owner when that comment is posted
// or the description referencing it is saved. Deleting the comment/issue
// cascades the row away; an orphaned upload (composed but never submitted)
// stays until a future cleanup sweep.
export const uploadAttachments = pgTable("upload_attachments", {
  id: uuid("id").primaryKey().defaultRandom(),
  uploadedBy: uuid("uploaded_by")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  commentId: uuid("comment_id").references(() => comments.id, {
    onDelete: "cascade",
  }),
  // Set when the upload is embedded in an issue description (VIBE-372).
  issueId: uuid("issue_id").references(() => issues.id, {
    onDelete: "cascade",
  }),
  filename: text("filename").notNull(),
  mime: text("mime").notNull(),
  sizeBytes: integer("size_bytes").notNull(),
  // Relative name under VIBE_UPLOADS_DIR (e.g. `<id>.png`).
  storageKey: text("storage_key").notNull(),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

export type UploadAttachment = typeof uploadAttachments.$inferSelect;
export type NewUploadAttachment = typeof uploadAttachments.$inferInsert;
