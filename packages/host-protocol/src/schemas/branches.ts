import { z } from "zod";

export const ListBranchesRequestSchema = z.object({
  repoPath: z.string().min(1),
});
export type ListBranchesRequest = z.infer<typeof ListBranchesRequestSchema>;

export const ListBranchesResponseSchema = z.object({
  /** Local + remote branch names, de-duplicated and sorted. */
  branches: z.array(z.string()),
  /** The branch currently checked out in the repo, if any. */
  currentBranch: z.string().nullable(),
});
export type ListBranchesResponse = z.infer<typeof ListBranchesResponseSchema>;
