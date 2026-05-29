import { z } from "zod";

// Issue keys are constrained on the web side to `[A-Z][A-Z0-9]+-\d+`,
// but we still validate here as defense in depth — the host uses this
// directly as a path segment.
const IssueKeySchema = z
  .string()
  .min(1)
  .max(64)
  .regex(/^[A-Z][A-Z0-9]+-\d+$/);

export const EnsureIssueWorktreeRequestSchema = z.object({
  repoPath: z.string().min(1),
  issueKey: IssueKeySchema,
  /**
   * Optional base branch the new worktree branches from. When omitted the
   * worktree is created off the repo's current HEAD (legacy behaviour);
   * when set, the host fetches and branches from `origin/<baseBranch>`
   * (falling back to the local ref).
   */
  baseBranch: z.string().trim().min(1).max(255).optional(),
});
export type EnsureIssueWorktreeRequest = z.infer<
  typeof EnsureIssueWorktreeRequestSchema
>;

export const EnsureIssueWorktreeResponseSchema = z.object({
  /** Absolute path on disk where the worktree lives. */
  worktreePath: z.string(),
});
export type EnsureIssueWorktreeResponse = z.infer<
  typeof EnsureIssueWorktreeResponseSchema
>;

export const RemoveIssueWorktreeRequestSchema = z.object({
  repoPath: z.string().min(1),
  issueKey: IssueKeySchema,
});
export type RemoveIssueWorktreeRequest = z.infer<
  typeof RemoveIssueWorktreeRequestSchema
>;

export const RemoveIssueWorktreeResponseSchema = z.object({
  removed: z.boolean(),
});
export type RemoveIssueWorktreeResponse = z.infer<
  typeof RemoveIssueWorktreeResponseSchema
>;
