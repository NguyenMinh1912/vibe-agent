import { z } from "zod";

import { PaginationSchema } from "./common";
import type { AgentRunStatus } from "./session-schema";

export const IssueStatusSchema = z.enum([
  "backlog",
  "todo",
  "in_progress",
  "in_review",
  "done",
  "cancelled",
]);
export type IssueStatus = z.infer<typeof IssueStatusSchema>;

export const IssuePrioritySchema = z.enum([
  "no_priority",
  "urgent",
  "high",
  "medium",
  "low",
]);
export type IssuePriority = z.infer<typeof IssuePrioritySchema>;

// Discriminator between regular work-item issues and chat-style
// conversations that show up in the project's chat tab.
export const IssueKindSchema = z.enum(["issue", "conversation"]);
export type IssueKind = z.infer<typeof IssueKindSchema>;

// Description is stored as HTML produced by the rich-text editor.
// Cap is generous to leave room for markup overhead.
const DESCRIPTION_MAX = 50_000;

export const CreateIssueSchema = z.object({
  projectId: z.string().uuid(),
  title: z.string().trim().min(1, { message: "Title is required" }).max(200),
  description: z.string().trim().max(DESCRIPTION_MAX).optional(),
  kind: IssueKindSchema.optional(),
  status: IssueStatusSchema.optional(),
  priority: IssuePrioritySchema.optional(),
  typeId: z.string().uuid().nullable().optional(),
  parentIssueId: z.string().uuid().nullable().optional(),
});
export type CreateIssueInput = z.infer<typeof CreateIssueSchema>;

export const UpdateIssueSchema = z
  .object({
    title: z.string().trim().min(1).max(200).optional(),
    description: z.string().trim().max(DESCRIPTION_MAX).nullable().optional(),
    status: IssueStatusSchema.optional(),
    priority: IssuePrioritySchema.optional(),
    typeId: z.string().uuid().nullable().optional(),
    parentIssueId: z.string().uuid().nullable().optional(),
  })
  .refine((v) => Object.keys(v).length > 0, {
    message: "At least one field is required",
  });
export type UpdateIssueInput = z.infer<typeof UpdateIssueSchema>;

// `status` accepts either a single value or repeated `?status=…&status=…`
// query params, which Next's URLSearchParams surfaces as an array.
//
// `q` is a JQL-style search string (see `@/lib/issue-search`). The server
// trims and ignores empty values, so callers can pass through whatever
// the user typed.
//
// `kind` filters to a single bucket (regular issues vs chat
// conversations). Defaults to "issue" on the server so existing list
// callers keep their pre-conversation behaviour.
export const ListIssuesQuerySchema = PaginationSchema.extend({
  projectId: z.string().uuid(),
  status: z
    .union([IssueStatusSchema, z.array(IssueStatusSchema).min(1)])
    .optional(),
  priority: IssuePrioritySchema.optional(),
  kind: IssueKindSchema.optional(),
  q: z.string().max(2000).optional(),
  // Filter to children of a specific parent. Mutually exclusive with
  // `topLevelOnly` — the server prefers `parentIssueId` if both are set.
  parentIssueId: z.string().uuid().optional(),
  // When true, restrict to issues with no parent. Coerced so
  // `?topLevelOnly=true` query strings work.
  topLevelOnly: z.coerce.boolean().optional(),
});
export type ListIssuesQuery = z.infer<typeof ListIssuesQuerySchema>;

// Minimal parent projection bundled into the single-issue DTO so the
// detail page can render a breadcrumb without a second fetch.
export type IssueParentRef = {
  id: string;
  key: string;
  title: string;
};

// Live snapshot of the issue's most recent agent session — used by the
// issues list to surface "is the agent working" + "what is it doing now".
export type IssueAgentSnapshot = {
  status: AgentRunStatus;
  currentTask: string | null;
  // True when the agent's interactive turn is paused on an AskUserQuestion
  // prompt waiting for the user — drives the pending-question dot on the
  // issue row (VIBE-281). Cleared when the user views the issue/session.
  hasPendingQuestion: boolean;
  updatedAt: string;
};

// State of the most recent async `gh pr create` job for an issue. The
// API now returns immediately and the actual push + PR creation runs in
// the background — clients watch this field on `issue.updated` events to
// know when the URL lands or the job fails.
export const PrCreationStatusSchema = z.enum(["idle", "pending", "failed"]);
export type PrCreationStatus = z.infer<typeof PrCreationStatusSchema>;

export type IssueDTO = {
  id: string;
  projectId: string;
  // Jira-style key, e.g. "ABC-1". Server-allocated at create time and
  // immutable thereafter.
  key: string;
  title: string;
  description: string | null;
  kind: IssueKind;
  status: IssueStatus;
  priority: IssuePriority;
  typeId: string | null;
  parentIssueId: string | null;
  // Resolved parent reference. Populated by `getIssueById`; list endpoints
  // leave it `null` to keep the projection cheap — consumers that need the
  // breadcrumb fall back to `parentIssueId`.
  parent: IssueParentRef | null;
  prUrl: string | null;
  prCreationStatus: PrCreationStatus;
  prCreationError: string | null;
  agent: IssueAgentSnapshot | null;
  // Number of agent context docs (linkEntity = 'agent_issue_docs') attached to
  // the issue. Drives the doc-count badge on issue cards. Computed, not stored.
  agentDocCount: number;
  createdAt: string;
  updatedAt: string;
};

export type DiffFileStatus =
  | "added"
  | "modified"
  | "deleted"
  | "renamed"
  | "copied"
  | "type-changed";

export type IssueDiffFileDTO = {
  path: string;
  oldPath: string | null;
  status: DiffFileStatus;
  additions: number;
  deletions: number;
  isBinary: boolean;
  patch: string;
};

export type IssueDiffDTO = {
  baseRef: string | null;
  files: IssueDiffFileDTO[];
};

export type IssueCommitDTO = {
  sha: string;
  shortSha: string;
  message: string;
  author: string;
  authorEmail: string;
  timestamp: string;
};

export type IssueCommitsDTO = {
  commits: IssueCommitDTO[];
};

export const CreatePrSchema = z.object({
  title: z.string().trim().min(1, { message: "Title is required" }).max(200),
  body: z.string().trim().max(20000).optional(),
  draft: z.boolean().optional(),
  base: z
    .string()
    .trim()
    .min(1)
    .max(255)
    .regex(/^[^\s]+$/, { message: "Base must not contain whitespace" })
    .optional(),
});
export type CreatePrInput = z.infer<typeof CreatePrSchema>;

// Response from POST /issues/:id/pr. The endpoint accepts the job and
// returns before the background work finishes — clients should pick the
// final URL up from the next `issue.updated` event (or by polling the
// issue) and surface `prCreationError` when status flips to "failed".
export type CreatePullRequestAccepted = {
  status: PrCreationStatus;
};
