import {
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";

import { users } from "./users";

export const hostStatusEnum = pgEnum("host_status", [
  "awaiting_connection",
  "connected",
  "disconnected",
]);

export const hostMemberRoleEnum = pgEnum("host_member_role", [
  "owner",
  "admin",
  "member",
]);

export const hosts = pgTable("hosts", {
  id: uuid("id").primaryKey().defaultRandom(),
  ownerId: uuid("owner_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  // bcrypt hash of the plaintext API key. The web app verifies inbound
  // host-agent WS connections by hashing the bearer token and comparing.
  tokenHash: text("token_hash").notNull(),
  // First 8 chars of the plaintext (e.g. "vbh_a1b2") — UI display only,
  // so users can recognise which key is which after creation.
  tokenPrefix: text("token_prefix").notNull(),
  status: hostStatusEnum("status").notNull().default("awaiting_connection"),
  protocolVersion: text("protocol_version"),
  clientInfo: jsonb("client_info"),
  lastSeenAt: timestamp("last_seen_at"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

export const hostMembers = pgTable(
  "host_members",
  {
    hostId: uuid("host_id")
      .notNull()
      .references(() => hosts.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    role: hostMemberRoleEnum("role").notNull().default("member"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (table) => [primaryKey({ columns: [table.hostId, table.userId] })],
);

export type Host = typeof hosts.$inferSelect;
export type NewHost = typeof hosts.$inferInsert;
export type HostMember = typeof hostMembers.$inferSelect;
export type NewHostMember = typeof hostMembers.$inferInsert;
