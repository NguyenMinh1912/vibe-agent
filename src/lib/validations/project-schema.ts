import { z } from "zod";

import { PaginationSchema } from "./common";

const PreviewScriptField = z
  .string()
  .trim()
  .max(2048)
  .nullable()
  .transform((v) => (v && v.length > 0 ? v : null));

// SSH host alias as it would appear in the user's ~/.ssh/config (or
// `user@host[:port]`). Restrict to a safe character set so it can't be
// smuggled into the vscode:// URL.
const VscodeSshHostField = z
  .string()
  .trim()
  .max(255)
  .nullable()
  .transform((v) => (v && v.length > 0 ? v : null))
  .refine((v) => v === null || /^[A-Za-z0-9._@:\-]+$/.test(v), {
    message:
      "SSH host may only contain letters, numbers, '.', '_', '-', '@', ':'",
  });

export const CreateProjectSchema = z.object({
  name: z.string().trim().min(1, { message: "Name is required" }).max(100),
  repoPath: z
    .string()
    .trim()
    .min(1, { message: "Repo path is required" })
    .max(1024),
  previewScript: PreviewScriptField.optional(),
  vscodeSshHost: VscodeSshHostField.optional(),
});
export type CreateProjectInput = z.infer<typeof CreateProjectSchema>;

export const UpdateProjectSchema = z
  .object({
    name: z.string().trim().min(1).max(100).optional(),
    repoPath: z.string().trim().min(1).max(1024).optional(),
    previewScript: PreviewScriptField.optional(),
    vscodeSshHost: VscodeSshHostField.optional(),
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
  vscodeSshHost: string | null;
  createdAt: string;
  updatedAt: string;
};
