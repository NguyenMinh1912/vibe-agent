import { z } from "zod";

export const BrowseFolderQuerySchema = z.object({
  path: z.string().trim().min(1).max(4096).optional(),
});
export type BrowseFolderQuery = z.infer<typeof BrowseFolderQuerySchema>;

export type FolderEntryDTO = {
  name: string;
  path: string;
  isGitRepo: boolean;
};

export type BrowseFolderDTO = {
  path: string;
  parent: string | null;
  home: string;
  entries: FolderEntryDTO[];
};

export const CreateFolderInputSchema = z.object({
  parent: z.string().trim().min(1).max(4096),
  name: z.string().trim().min(1).max(255),
});
export type CreateFolderInput = z.infer<typeof CreateFolderInputSchema>;

export type CreateFolderDTO = {
  path: string;
};

export const SearchProjectFilesQuerySchema = z.object({
  q: z.string().trim().max(200).optional(),
  limit: z.coerce.number().int().positive().max(50).default(20),
});
export type SearchProjectFilesQuery = z.infer<
  typeof SearchProjectFilesQuerySchema
>;

export type ProjectFileEntryDTO = {
  /** Path relative to the project's repo root, using forward slashes. */
  path: string;
  /** File basename (last segment of `path`). */
  name: string;
};
