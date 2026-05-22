import { z } from "zod";

const IconSchema = z
  .string()
  .trim()
  .max(40)
  .regex(/^[a-z0-9-]+$/, {
    message: "Icon must be a valid kebab-case identifier",
  });

export const IssueTypeSchema = z.object({
  name: z.string().trim().min(1, { message: "Name is required" }).max(50),
  color: z
    .string()
    .trim()
    .regex(/^#[0-9A-Fa-f]{6}$/, { message: "Color must be a valid hex color" })
    .optional()
    .default("#6B7280"),
  icon: IconSchema.nullable().optional(),
});

export const CreateIssueTypeSchema = IssueTypeSchema;
export type CreateIssueTypeInput = z.infer<typeof CreateIssueTypeSchema>;

export const UpdateIssueTypeSchema = z
  .object({
    name: z.string().trim().min(1).max(50).optional(),
    color: z
      .string()
      .trim()
      .regex(/^#[0-9A-Fa-f]{6}$/, { message: "Color must be a valid hex color" })
      .optional(),
    icon: IconSchema.nullable().optional(),
  })
  .refine((v) => Object.keys(v).length > 0, {
    message: "At least one field is required",
  });
export type UpdateIssueTypeInput = z.infer<typeof UpdateIssueTypeSchema>;

export type IssueTypeDTO = {
  id: string;
  projectId: string;
  name: string;
  color: string;
  icon: string | null;
  createdAt: string;
  updatedAt: string;
};

export const DEFAULT_ISSUE_TYPES: Array<{
  name: string;
  color: string;
  icon: string;
}> = [
  { name: "Story", color: "#22C55E", icon: "bookmark" },
  { name: "Task", color: "#3B82F6", icon: "check-square" },
  { name: "Improvement", color: "#8B5CF6", icon: "arrow-up" },
  { name: "Bug", color: "#EF4444", icon: "bug" },
];
