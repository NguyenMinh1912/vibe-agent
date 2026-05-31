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

import { createBitbucketProvider } from "./bitbucket";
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

const BITBUCKET_SSH_HINT =
  "Bitbucket pull-request operations over an SSH `origin` need a fallback " +
  "access token. Add one in this project's settings (Integrations → " +
  "Bitbucket Cloud), switch the remote to HTTPS (with an app password in " +
  "git's credential helper), or keep SSH for push-only and create PRs " +
  "manually.";

export interface ResolveProviderOptions {
  /**
   * Per-project Bitbucket token (already decrypted). Lets a Bitbucket
   * project whose `origin` is SSH still drive REST PR operations, and
   * overrides the host's git credential / env vars when present. Ignored
   * for GitHub.
   */
  bitbucketToken?: string | null;
  /**
   * Username/email paired with {@link bitbucketToken} to select Basic auth
   * (API token / app password) over Bearer (Access Token). Ignored for
   * GitHub.
   */
  bitbucketUsername?: string | null;
}

/**
 * Resolve the right {@link GitProvider} for a repo by reading its
 * `origin` remote and detecting the host (github.com / bitbucket.org).
 */
export async function resolveProvider(
  repoPath: string,
  opts: ResolveProviderOptions = {},
): Promise<GitProvider> {
  const remoteUrl = await readOriginUrl(repoPath);
  const parsed = parseRemoteUrl(remoteUrl);
  if (!parsed) {
    throw ApiError.unprocessable(
      `Repository origin '${remoteUrl}' is not a recognised GitHub or Bitbucket URL`,
    );
  }

  if (parsed.provider === "github") {
    return createGithubProvider({
      repoPath,
      owner: parsed.owner,
      repo: parsed.repo,
    });
  }

  // bitbucket — the REST API works over any transport, but an SSH
  // `origin` has no HTTPS push credential to borrow, so it needs the
  // project's fallback token (VIBE-308). HTTPS still works without one.
  const bitbucketToken = opts.bitbucketToken?.trim() || null;
  if (parsed.transport === "ssh" && !bitbucketToken) {
    throw ApiError.unprocessable(BITBUCKET_SSH_HINT);
  }
  return createBitbucketProvider({
    repoPath,
    host: parsed.host,
    workspace: parsed.owner,
    repoSlug: parsed.repo,
    fallbackToken: bitbucketToken,
    fallbackUsername: opts.bitbucketUsername?.trim() || null,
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
      "Failed to read git remote URL for this project. Ensure the repo has an 'origin' remote pointing to GitHub or Bitbucket.",
    );
  }
}
