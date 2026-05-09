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
});
export type GetDiffRequest = z.infer<typeof GetDiffRequestSchema>;

export const GetDiffResponseSchema = z.object({
  /** Resolved fork-point SHA, or null when no upstream candidate matched. */
  baseRef: z.string().nullable(),
  files: z.array(DiffFileSchema),
});
export type GetDiffResponse = z.infer<typeof GetDiffResponseSchema>;
