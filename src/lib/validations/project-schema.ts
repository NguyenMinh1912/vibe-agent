import { z } from "zod";

import { PaginationSchema } from "./common";

const PreviewScriptField = z
  .string()
  .trim()
  .max(2048)
  .nullable()
  .transform((v) => (v && v.length > 0 ? v : null));

export const CreateProjectSchema = z.object({
  name: z.string().trim().min(1, { message: "Name is required" }).max(100),
  repoPath: z
    .string()
    .trim()
    .min(1, { message: "Repo path is required" })
    .max(1024),
  previewScript: PreviewScriptField.optional(),
});
export type CreateProjectInput = z.infer<typeof CreateProjectSchema>;

export const UpdateProjectSchema = z
  .object({
    name: z.string().trim().min(1).max(100).optional(),
    repoPath: z.string().trim().min(1).max(1024).optional(),
    previewScript: PreviewScriptField.optional(),
  })
  .refine((v) => Object.keys(v).length > 0, {
    message: "At least one field is required",
  });
export type UpdateProjectInput = z.infer<typeof UpdateProjectSchema>;

export const ListProjectsQuerySchema = PaginationSchema;
export type ListProjectsQuery = z.infer<typeof ListProjectsQuerySchema>;

export type ProjectDTO = {
  id: string;
  name: string;
  repoPath: string;
  previewScript: string | null;
  createdAt: string;
  updatedAt: string;
};
