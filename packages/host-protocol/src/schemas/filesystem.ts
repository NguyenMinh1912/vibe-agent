import { z } from "zod";

// ---- browseFolder ----------------------------------------------------

export const BrowseFolderRequestSchema = z.object({
  path: z.string().trim().min(1).max(4096).optional(),
});
export type BrowseFolderRequest = z.infer<typeof BrowseFolderRequestSchema>;

export const FolderEntrySchema = z.object({
  name: z.string(),
  path: z.string(),
  isGitRepo: z.boolean(),
});
export type FolderEntry = z.infer<typeof FolderEntrySchema>;

export const BrowseFolderResponseSchema = z.object({
  path: z.string(),
  parent: z.string().nullable(),
  home: z.string(),
  entries: z.array(FolderEntrySchema),
});
export type BrowseFolderResponse = z.infer<typeof BrowseFolderResponseSchema>;

// ---- createFolder ----------------------------------------------------

// `name` is a single path segment created inside `parent`. The host
// validates that it doesn't escape the parent (no slashes, no `..`).
export const CreateFolderRequestSchema = z.object({
  parent: z.string().min(1).max(4096),
  name: z.string().trim().min(1).max(255),
});
export type CreateFolderRequest = z.infer<typeof CreateFolderRequestSchema>;

export const CreateFolderResponseSchema = z.object({
  path: z.string(),
});
export type CreateFolderResponse = z.infer<typeof CreateFolderResponseSchema>;

// ---- searchProjectFiles ----------------------------------------------

// Web resolves `projectId` -> `repoPath` before crossing the boundary so
// the host service stays out of the projects table. The host only needs
// to know which directory to enumerate.
export const SearchProjectFilesRequestSchema = z.object({
  repoPath: z.string().min(1),
  query: z.string().trim().max(200).optional(),
  limit: z.coerce.number().int().positive().max(50).default(20),
});
export type SearchProjectFilesRequest = z.infer<
  typeof SearchProjectFilesRequestSchema
>;

export const ProjectFileEntrySchema = z.object({
  /** Path relative to the project's repo root, using forward slashes. */
  path: z.string(),
  /** File basename (last segment of `path`). */
  name: z.string(),
});
export type ProjectFileEntry = z.infer<typeof ProjectFileEntrySchema>;

export const SearchProjectFilesResponseSchema = z.array(ProjectFileEntrySchema);
export type SearchProjectFilesResponse = z.infer<
  typeof SearchProjectFilesResponseSchema
>;
