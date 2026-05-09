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
});
export type CreateIssueInput = z.infer<typeof CreateIssueSchema>;

export const UpdateIssueSchema = z
  .object({
    title: z.string().trim().min(1).max(200).optional(),
    description: z.string().trim().max(DESCRIPTION_MAX).nullable().optional(),
    status: IssueStatusSchema.optional(),
    priority: IssuePrioritySchema.optional(),
    typeId: z.string().uuid().nullable().optional(),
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
});
export type ListIssuesQuery = z.infer<typeof ListIssuesQuerySchema>;

// Live snapshot of the issue's most recent agent session — used by the
// issues list to surface "is the agent working" + "what is it doing now".
export type IssueAgentSnapshot = {
  status: AgentRunStatus;
  currentTask: string | null;
  updatedAt: string;
};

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
  prUrl: string | null;
  agent: IssueAgentSnapshot | null;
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

export type PullRequestDTO = {
  url: string;
};
