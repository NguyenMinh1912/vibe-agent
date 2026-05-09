import { z } from "zod";

export const ScmChangeStatusSchema = z.enum([
  "added",
  "modified",
  "deleted",
  "renamed",
  "copied",
  "type-changed",
  "untracked",
  "conflicted",
]);
export type ScmChangeStatusDTO = z.infer<typeof ScmChangeStatusSchema>;

export type ScmChangeDTO = {
  path: string;
  oldPath: string | null;
  status: ScmChangeStatusDTO;
};

export type ScmStatusDTO = {
  branch: string | null;
  ahead: number;
  behind: number;
  staged: ScmChangeDTO[];
  unstaged: ScmChangeDTO[];
  untracked: ScmChangeDTO[];
};

export const ScmPathsSchema = z.object({
  paths: z.array(z.string().min(1).max(4096)).min(1).max(1000),
});
export type ScmPathsInput = z.infer<typeof ScmPathsSchema>;

export const ScmCommitSchema = z.object({
  message: z.string().trim().min(1).max(2000),
});
export type ScmCommitInput = z.infer<typeof ScmCommitSchema>;

export const ScmFileDiffQuerySchema = z.object({
  path: z.string().trim().min(1).max(4096),
  source: z.enum(["staged", "unstaged"]).default("unstaged"),
});
export type ScmFileDiffQuery = z.infer<typeof ScmFileDiffQuerySchema>;

export type ScmFileDiffDTO = {
  path: string;
  oldPath: string | null;
  status: ScmChangeStatusDTO;
  patch: string;
  isBinary: boolean;
  source: "staged" | "unstaged";
};

export type ScmCommitResultDTO = {
  sha: string;
  branch: string | null;
};
