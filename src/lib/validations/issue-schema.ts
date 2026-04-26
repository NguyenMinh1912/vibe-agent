import { z } from "zod";

import { PaginationSchema } from "./common";

export const IssueStatusSchema = z.enum([
  "backlog",
  "todo",
  "in_progress",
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

export const CreateIssueSchema = z.object({
  projectId: z.string().uuid(),
  title: z.string().trim().min(1, { message: "Title is required" }).max(200),
  description: z.string().trim().max(5000).optional(),
  status: IssueStatusSchema.optional(),
  priority: IssuePrioritySchema.optional(),
});
export type CreateIssueInput = z.infer<typeof CreateIssueSchema>;

export const UpdateIssueSchema = z
  .object({
    title: z.string().trim().min(1).max(200).optional(),
    description: z.string().trim().max(5000).nullable().optional(),
    status: IssueStatusSchema.optional(),
    priority: IssuePrioritySchema.optional(),
  })
  .refine((v) => Object.keys(v).length > 0, {
    message: "At least one field is required",
  });
export type UpdateIssueInput = z.infer<typeof UpdateIssueSchema>;

export const ListIssuesQuerySchema = PaginationSchema.extend({
  projectId: z.string().uuid(),
  status: IssueStatusSchema.optional(),
  priority: IssuePrioritySchema.optional(),
});
export type ListIssuesQuery = z.infer<typeof ListIssuesQuerySchema>;

export type IssueDTO = {
  id: string;
  projectId: string;
  title: string;
  description: string | null;
  status: IssueStatus;
  priority: IssuePriority;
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
