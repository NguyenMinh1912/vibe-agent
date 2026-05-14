import { pgEnum, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";

export const userRoleEnum = pgEnum("user_role", ["admin", "member"]);

// Onboarding step pointer values. `null` means "not started"; `done`
// is mirrored by a non-null `onboardingCompletedAt`.
export const ONBOARDING_STEPS = [
  "welcome",
  "profile",
  "workspace",
  "project",
  "done",
] as const;
export type OnboardingStep = (typeof ONBOARDING_STEPS)[number];

export const users = pgTable("users", {
  id: uuid("id").primaryKey().defaultRandom(),
  email: text("email").notNull().unique(),
  passwordHash: text("password_hash").notNull(),
  name: text("name").notNull(),
  role: userRoleEnum("role").notNull().default("member"),
  // Currently-selected host for routing host-side calls. Plain uuid (no
  // drizzle `.references()` callback) to avoid a circular import with
  // ./hosts; the FK constraint is added in the migration via raw SQL.
  activeHostId: uuid("active_host_id"),
  onboardingStep: text("onboarding_step"),
  onboardingCompletedAt: timestamp("onboarding_completed_at"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

export type User = typeof users.$inferSelect;
export type NewUser = typeof users.$inferInsert;
