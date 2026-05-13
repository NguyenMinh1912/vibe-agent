import {
  index,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

import { users } from "./users";

// Where the token came from. Only `web` (FCM web push) is wired today;
// the column exists so a future mobile client can register against the
// same table without a schema bump.
export const userDevicePlatformEnum = pgEnum("user_device_platform", [
  "web",
  "ios",
  "android",
]);

export const userDevices = pgTable(
  "user_devices",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    // FCM registration token. Unique across users — Firebase reissues
    // tokens on a per-install basis, so a token moving between accounts
    // means the previous account's row should be replaced (handled in
    // the repository via upsert on this column).
    token: text("token").notNull(),
    platform: userDevicePlatformEnum("platform").notNull().default("web"),
    userAgent: text("user_agent"),
    lastSeenAt: timestamp("last_seen_at").notNull().defaultNow(),
    // Soft-revoke: set when the FCM Admin SDK reports the token as
    // expired/unregistered, or when the user signs out. We keep the
    // row for audit; the dispatcher filters on revokedAt IS NULL.
    revokedAt: timestamp("revoked_at"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("user_devices_token_idx").on(t.token),
    index("user_devices_user_active_idx").on(t.userId, t.revokedAt),
  ],
);

export type UserDevice = typeof userDevices.$inferSelect;
export type NewUserDevice = typeof userDevices.$inferInsert;
