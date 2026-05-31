import { z } from "zod";

import { PaginationSchema } from "./common";
import { DEFAULT_ISSUE_TYPES, IssueTypeSchema } from "./issue-type-schema";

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

// Per-project Bitbucket access token (a workspace/project/repository
// access token used as a Bearer credential for the REST API). Write-only
// secret: empty string clears the stored token. Bitbucket tokens are
// opaque; cap the length generously and forbid whitespace/control chars
// so a stray paste can't smuggle a header into the API request.
const BitbucketTokenField = z
  .string()
  .trim()
  .max(1024)
  .nullable()
  .transform((v) => (v && v.length > 0 ? v : null))
  .refine((v) => v === null || /^[\x21-\x7e]+$/.test(v), {
    message: "Bitbucket token must not contain spaces or control characters",
  });

// Base branch new issue worktrees are created from. A git branch name —
// reject whitespace and the characters git itself forbids in refs so it
// can't be smuggled into a `git worktree add` invocation. Empty → null
// (fall back to the repo's current HEAD).
const WorktreeBaseBranchField = z
  .string()
  .trim()
  .max(255)
  .nullable()
  .transform((v) => (v && v.length > 0 ? v : null))
  .refine((v) => v === null || /^[^\s~^:?*[\\]+$/.test(v), {
    message: "Invalid git branch name",
  });

// Jira-style project key: 2-10 chars, must start with a letter, then
// uppercase letters or digits (e.g. "ABC", "PROJ", "WEB2"). Server
// uppercases and validates again before insert.
export const ProjectKeyField = z
  .string()
  .trim()
  .min(2, { message: "Key must be at least 2 characters" })
  .max(10, { message: "Key must be at most 10 characters" })
  .transform((v) => v.toUpperCase())
  .refine((v) => /^[A-Z][A-Z0-9]+$/.test(v), {
    message: "Key must start with a letter and contain only letters and digits",
  });

export const CreateProjectSchema = z.object({
  name: z.string().trim().min(1, { message: "Name is required" }).max(100),
  // Optional: when omitted the server auto-generates a unique key from name.
  key: ProjectKeyField.optional(),
  repoPath: z
    .string()
    .trim()
    .min(1, { message: "Repo path is required" })
    .max(1024),
  worktreeBaseBranch: WorktreeBaseBranchField.optional(),
  previewScript: PreviewScriptField.optional(),
  vscodeSshHost: VscodeSshHostField.optional(),
  // Issue types to create for the project. Defaults to DEFAULT_ISSUE_TYPES when omitted.
  issueTypes: z.array(IssueTypeSchema).min(1).optional().default(DEFAULT_ISSUE_TYPES),
});
export type CreateProjectInput = z.infer<typeof CreateProjectSchema>;

export const UpdateProjectSchema = z
  .object({
    name: z.string().trim().min(1).max(100).optional(),
    repoPath: z.string().trim().min(1).max(1024).optional(),
    worktreeBaseBranch: WorktreeBaseBranchField.optional(),
    previewScript: PreviewScriptField.optional(),
    vscodeSshHost: VscodeSshHostField.optional(),
    bitbucketToken: BitbucketTokenField.optional(),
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
  key: string;
  repoPath: string;
  worktreeBaseBranch: string | null;
  previewScript: string | null;
  vscodeSshHost: string | null;
  // Whether a fallback Bitbucket access token is stored for this project.
  // The token itself is write-only and never serialised to the client.
  hasBitbucketToken: boolean;
  createdAt: string;
  updatedAt: string;
};
