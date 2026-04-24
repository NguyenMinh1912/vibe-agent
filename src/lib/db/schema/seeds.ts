import { pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";

export const seeds = pgTable("seeds", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull().unique(),
  appliedAt: timestamp("applied_at").notNull().defaultNow(),
});

export type Seed = typeof seeds.$inferSelect;
export type NewSeed = typeof seeds.$inferInsert;
