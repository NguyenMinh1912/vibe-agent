import "server-only";

import { execFile } from "node:child_process";
import { promisify } from "node:util";

import { parseRemoteUrl, type ScmProvider } from "@vibe/scm";

import { ApiError } from "@/lib/api";
import type {
  ListProjectPullRequestsQuery,
  MergePullRequestInput,
  PullRequestDTO,
} from "@/lib/validations/pull-request-schema";

import { createGithubProvider } from "./github";

const execFileP = promisify(execFile);

export interface ProviderCreatePrInput {
  /** Worktree to run the provider from (cwd for `gh`, push source). */
  worktreePath: string;
  /** Source branch the PR is opened from. */
  branchName: string;
  title: string;
  body?: string;
  draft?: boolean;
  /** Target branch; provider default branch when omitted. */
  base?: string;
}

/**
 * Provider-neutral pull-request operations. `git push` is handled by the
 * caller before `createPullRequest` — it works against any remote and is
 * not part of this interface.
 */
export interface GitProvider {
  readonly provider: ScmProvider;
  createPullRequest(input: ProviderCreatePrInput): Promise<{ url: string }>;
  getPullRequest(prNumber: number): Promise<PullRequestDTO | null>;
  listPullRequests(
    query: ListProjectPullRequestsQuery,
  ): Promise<{ items: PullRequestDTO[]; total: number }>;
  mergePullRequest(
    prNumber: number,
    input: MergePullRequestInput,
  ): Promise<void>;
  /** Extract the PR number from a stored PR URL, or null if it isn't ours. */
  parsePrUrl(url: string): number | null;
}

/**
 * Resolve the right {@link GitProvider} for a repo by reading its
 * `origin` remote and detecting the host. Currently GitHub only; the
 * dispatch is the extension point for additional providers.
 */
export async function resolveProvider(
  repoPath: string,
): Promise<GitProvider> {
  const remoteUrl = await readOriginUrl(repoPath);
  const parsed = parseRemoteUrl(remoteUrl);
  if (!parsed) {
    throw ApiError.unprocessable(
      `Repository origin '${remoteUrl}' is not a recognised GitHub URL`,
    );
  }

  return createGithubProvider({
    repoPath,
    owner: parsed.owner,
    repo: parsed.repo,
  });
}

async function readOriginUrl(repoPath: string): Promise<string> {
  try {
    const { stdout } = await execFileP(
      "git",
      ["-C", repoPath, "remote", "get-url", "origin"],
      { encoding: "utf8", maxBuffer: 1024 * 1024 },
    );
    return stdout.trim();
  } catch {
    throw ApiError.unprocessable(
      "Failed to read git remote URL for this project. Ensure the repo has an 'origin' remote pointing to GitHub.",
    );
  }
}
