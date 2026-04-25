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

const DescriptionSchema = z
  .string()
  .trim()
  .max(10_000, { message: "Description is too long" })
  .transform((v) => (v === "" ? null : v))
  .nullish()
  .transform((v) => v ?? null);

export const CreateIssueSchema = z.object({
  projectId: z.string().uuid({ message: "projectId must be a UUID" }),
  title: z.string().trim().min(1, { message: "Title is required" }).max(200),
  description: DescriptionSchema,
  status: IssueStatusSchema.default("backlog"),
  priority: IssuePrioritySchema.default("no_priority"),
});
export type CreateIssueInput = z.infer<typeof CreateIssueSchema>;

export const UpdateIssueSchema = z
  .object({
    title: z.string().trim().min(1, { message: "Title is required" }).max(200),
    description: DescriptionSchema,
    status: IssueStatusSchema,
    priority: IssuePrioritySchema,
  })
  .partial()
  .refine((v) => Object.keys(v).length > 0, {
    message: "At least one field is required",
  });
export type UpdateIssueInput = z.infer<typeof UpdateIssueSchema>;

export const ListIssuesQuerySchema = PaginationSchema.extend({
  projectId: z.string().uuid({ message: "projectId must be a UUID" }),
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
