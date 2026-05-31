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
  // Optional per-project Bitbucket token, used as a fallback for REST
  // pull-request operations when the project's `origin` is SSH (or git's
  // HTTPS credential helper has no usable secret). Stored encrypted with
  // AES-256-GCM (VIBE_CICD_SECRET_KEY) — the `cipher`/`nonce` pair mirrors
  // the cicd_ssh_credentials pattern. Never leaves the server in plaintext;
  // the DTO only exposes whether a token is present.
  bitbucketTokenCipher: text("bitbucket_token_cipher"),
  bitbucketTokenNonce: text("bitbucket_token_nonce"),
  // Optional username/email paired with the token above. When set, the
  // REST API authenticates with Basic (`username:token`) instead of Bearer
  // — required for an Atlassian API token (username = account email) or a
  // legacy app password (username = account name). Left NULL the token is
  // sent as a Bearer Access Token. Not a secret (an email/handle), so it's
  // stored in plaintext and exposed in the DTO.
  bitbucketUsername: text("bitbucket_username"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

export type Project = typeof projects.$inferSelect;
export type NewProject = typeof projects.$inferInsert;
