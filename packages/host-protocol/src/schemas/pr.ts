import { z } from "zod";

export const CreatePullRequestRequestSchema = z.object({
  /** Absolute path to the worktree to push from. */
  worktreePath: z.string().min(1),
  /** Branch to push (and target with `gh pr create`). */
  branchName: z.string().min(1),
  title: z.string().min(1),
  body: z.string().optional(),
  draft: z.boolean().optional(),
  /** Optional `--base` for `gh pr create`. */
  base: z.string().optional(),
  /**
   * Per-project Bitbucket Access Token, decrypted web-side. Lets an
   * SSH-`origin` Bitbucket project still create PRs via REST, and overrides
   * the host's `BITBUCKET_ACCESS_TOKEN`. Sent as a Bearer credential.
   * Ignored for GitHub. (VIBE-308)
   */
  bitbucketToken: z.string().optional(),
});
export type CreatePullRequestRequest = z.infer<
  typeof CreatePullRequestRequestSchema
>;

export const CreatePullRequestResponseSchema = z.object({
  url: z.string(),
});
export type CreatePullRequestResponse = z.infer<
  typeof CreatePullRequestResponseSchema
>;
