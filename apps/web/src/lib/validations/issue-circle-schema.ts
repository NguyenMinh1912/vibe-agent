import { z } from "zod";

import { PaginationSchema } from "./common";
import { IssuePrioritySchema, IssueStatusSchema } from "./issue-schema";

const NameSchema = z
  .string()
  .trim()
  .min(1, { message: "Name is required" })
  .max(80);
const DescriptionSchema = z.string().trim().max(2000);

export const CreateIssueCircleSchema = z.object({
  name: NameSchema,
  description: DescriptionSchema.optional().default(""),
});
export type CreateIssueCircleInput = z.infer<typeof CreateIssueCircleSchema>;

export const UpdateIssueCircleSchema = z
  .object({
    name: NameSchema.optional(),
    description: DescriptionSchema.optional(),
    position: z.number().int().min(0).optional(),
  })
  .refine((v) => Object.keys(v).length > 0, {
    message: "At least one field is required",
  });
export type UpdateIssueCircleInput = z.infer<typeof UpdateIssueCircleSchema>;

export const ListCircleIssuesQuerySchema = PaginationSchema.extend({
  status: z
    .union([IssueStatusSchema, z.array(IssueStatusSchema).min(1)])
    .optional(),
  priority: IssuePrioritySchema.optional(),
  q: z.string().max(2000).optional(),
});
export type ListCircleIssuesQuery = z.infer<typeof ListCircleIssuesQuerySchema>;

export const AddIssuesToCircleSchema = z.object({
  issueIds: z.array(z.string().uuid()).min(1).max(200),
});
export type AddIssuesToCircleInput = z.infer<typeof AddIssuesToCircleSchema>;

export type IssueCircleDTO = {
  id: string;
  projectId: string;
  name: string;
  description: string | null;
  position: number;
  issueCount: number;
  createdAt: string;
  updatedAt: string;
};
