import { integer, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";

import { organizations } from "./organizations";

export const projects = pgTable("projects", {
  id: uuid("id").primaryKey().defaultRandom(),
  // Nullable so the schema migration is pure DDL; the prod seed
  // `001-tenant-backfill` populates this for every existing project,
  // and `createProject` always sets it for new ones. A follow-up
  // migration can ALTER … SET NOT NULL once the seed has run in prod.
  organizationId: uuid("organization_id").references(
    () => organizations.id,
    { onDelete: "restrict" },
  ),
  name: text("name").notNull(),
  // Short, human-readable, Jira-style identifier (e.g. "ABC", "PROJ").
  // Unique across all projects; used as the prefix for issue keys.
  key: text("key").notNull().unique(),
  // Monotonically increasing counter used to mint the next issue key for
  // this project. Always allocated via an atomic UPDATE … RETURNING so
  // concurrent issue creation can't hand out the same number.
  issueSequence: integer("issue_sequence").notNull().default(0),
  repoPath: text("repo_path").notNull(),
  // Base branch that new issue worktrees are created from. NULL keeps the
  // legacy behaviour: branch from the repo's current HEAD after a
  // `git pull --ff-only`. When set, worktrees branch from this ref
  // (preferring the freshly-fetched `origin/<branch>`).
  worktreeBaseBranch: text("worktree_base_branch"),
  previewScript: text("preview_script"),
  vscodeSshHost: text("vscode_ssh_host"),
  githubAccountLogin: text("github_account_login"),
  githubAccountId: text("github_account_id"),
  githubAccountType: text("github_account_type"),
  githubAccessToken: text("github_access_token"),
  githubRefreshToken: text("github_refresh_token"),
  githubTokenExpiresAt: timestamp("github_token_expires_at"),
  githubConnectedAt: timestamp("github_connected_at"),
  githubInstallationId: text("github_installation_id"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

export type Project = typeof projects.$inferSelect;
export type NewProject = typeof projects.$inferInsert;
