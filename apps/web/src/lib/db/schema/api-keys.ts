import { pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";

import { users } from "./users";

export const apiKeys = pgTable("api_keys", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: uuid("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  // SHA-256 of the plaintext token. We can do an O(1) lookup by hash
  // because tokens are 256 bits of entropy, so a fast hash is fine.
  keyHash: text("key_hash").notNull().unique(),
  // Visible prefix (e.g. "vibe_AbCd…") shown in the UI so a user can
  // identify which key is which without revealing the secret.
  prefix: text("prefix").notNull(),
  lastUsedAt: timestamp("last_used_at"),
  revokedAt: timestamp("revoked_at"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

export type ApiKey = typeof apiKeys.$inferSelect;
export type NewApiKey = typeof apiKeys.$inferInsert;
