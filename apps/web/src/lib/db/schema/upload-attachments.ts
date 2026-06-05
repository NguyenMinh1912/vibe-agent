import { integer, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";

import { comments } from "./comments";
import { users } from "./users";

// User-uploaded files (currently pasted/dropped images on comments). The
// canonical bytes live on the web app's local filesystem under
// VIBE_UPLOADS_DIR, keyed by `storageKey`. A row is created at upload time
// (while the comment is still being composed) with a null `commentId`, then
// linked to its comment when that comment is posted. Deleting the comment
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
  filename: text("filename").notNull(),
  mime: text("mime").notNull(),
  sizeBytes: integer("size_bytes").notNull(),
  // Relative name under VIBE_UPLOADS_DIR (e.g. `<id>.png`).
  storageKey: text("storage_key").notNull(),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

export type UploadAttachment = typeof uploadAttachments.$inferSelect;
export type NewUploadAttachment = typeof uploadAttachments.$inferInsert;
