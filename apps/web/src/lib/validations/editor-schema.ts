import { z } from "zod";

export const WorktreeTreeQuerySchema = z.object({
  path: z.string().trim().max(4096).optional(),
});
export type WorktreeTreeQuery = z.infer<typeof WorktreeTreeQuerySchema>;

export const WorktreeFileQuerySchema = z.object({
  path: z.string().trim().min(1).max(4096),
});
export type WorktreeFileQuery = z.infer<typeof WorktreeFileQuerySchema>;

export const WorktreeFileWriteSchema = z.object({
  path: z.string().trim().min(1).max(4096),
  content: z.string().max(5_000_000),
});
export type WorktreeFileWriteInput = z.infer<typeof WorktreeFileWriteSchema>;

export type WorktreeEntryDTO = {
  /** Path relative to the worktree root, using forward slashes. */
  path: string;
  name: string;
  kind: "file" | "directory";
};

export type WorktreeTreeDTO = {
  /** Path relative to the worktree root being listed (empty string for root). */
  path: string;
  entries: WorktreeEntryDTO[];
};

export type WorktreeFileContentDTO = {
  path: string;
  content: string;
  isBinary: boolean;
  size: number;
};
