import { z } from "zod";

import { IdSchema, PaginationSchema } from "./common";

export const MergePullRequestInputSchema = z.object({
  mergeMethod: z.enum(["merge", "squash", "rebase"]).default("merge"),
});
export type MergePullRequestInput = z.infer<typeof MergePullRequestInputSchema>;

export const PullRequestParamsSchema = IdSchema.extend({
  number: z.coerce.number().int().positive(),
});
export type PullRequestParams = z.infer<typeof PullRequestParamsSchema>;

export const PullRequestStateFilterSchema = z.enum(["open", "closed", "all"]);
export type PullRequestStateFilter = z.infer<typeof PullRequestStateFilterSchema>;

export const ListProjectPullRequestsQuerySchema = PaginationSchema.extend({
  state: PullRequestStateFilterSchema.default("open"),
});
export type ListProjectPullRequestsQuery = z.infer<
  typeof ListProjectPullRequestsQuerySchema
>;

export type PullRequestStateDTO = "open" | "closed" | "merged" | "draft";

export type PullRequestDTO = {
  id: number;
  number: number;
  title: string;
  state: PullRequestStateDTO;
  url: string;
  authorLogin: string | null;
  authorAvatarUrl: string | null;
  baseBranch: string;
  headBranch: string;
  createdAt: string;
  updatedAt: string;
  closedAt: string | null;
  mergedAt: string | null;
};
