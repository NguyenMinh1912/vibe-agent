import { z } from "zod";

import { PaginationSchema } from "./common";

export const CreateProjectSchema = z.object({
  name: z.string().trim().min(1, { message: "Name is required" }).max(100),
  repoPath: z
    .string()
    .trim()
    .min(1, { message: "Repo path is required" })
    .max(1024),
});
export type CreateProjectInput = z.infer<typeof CreateProjectSchema>;

export const ListProjectsQuerySchema = PaginationSchema;
export type ListProjectsQuery = z.infer<typeof ListProjectsQuerySchema>;

export type ProjectDTO = {
  id: string;
  name: string;
  repoPath: string;
  createdAt: string;
  updatedAt: string;
};
