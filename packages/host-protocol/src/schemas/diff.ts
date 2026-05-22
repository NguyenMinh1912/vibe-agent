import { z } from "zod";

export const DiffFileStatusSchema = z.enum([
  "added",
  "modified",
  "deleted",
  "renamed",
  "copied",
  "type-changed",
]);
export type DiffFileStatus = z.infer<typeof DiffFileStatusSchema>;

export const DiffFileSchema = z.object({
  path: z.string(),
  oldPath: z.string().nullable(),
  status: DiffFileStatusSchema,
  additions: z.number().int().nonnegative(),
  deletions: z.number().int().nonnegative(),
  isBinary: z.boolean(),
  patch: z.string(),
});
export type DiffFile = z.infer<typeof DiffFileSchema>;

export const GetDiffRequestSchema = z.object({
  /** Absolute path to a worktree on the host. */
  worktreePath: z.string().min(1),
  /**
   * Optional list of commit SHAs to scope the diff.
   * When omitted the full branch diff vs fork-point is returned.
   */
  commits: z.array(z.string()).optional(),
});
export type GetDiffRequest = z.infer<typeof GetDiffRequestSchema>;

// ---- Commit list -------------------------------------------------------

export const CommitSchema = z.object({
  sha: z.string(),
  shortSha: z.string(),
  message: z.string(),
  author: z.string(),
  authorEmail: z.string(),
  timestamp: z.string(),
});
export type Commit = z.infer<typeof CommitSchema>;

export const GetCommitsRequestSchema = z.object({
  worktreePath: z.string().min(1),
});
export type GetCommitsRequest = z.infer<typeof GetCommitsRequestSchema>;

export const GetCommitsResponseSchema = z.object({
  commits: z.array(CommitSchema),
});
export type GetCommitsResponse = z.infer<typeof GetCommitsResponseSchema>;

export const GetDiffResponseSchema = z.object({
  /** Resolved fork-point SHA, or null when no upstream candidate matched. */
  baseRef: z.string().nullable(),
  files: z.array(DiffFileSchema),
});
export type GetDiffResponse = z.infer<typeof GetDiffResponseSchema>;
