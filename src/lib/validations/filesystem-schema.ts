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
