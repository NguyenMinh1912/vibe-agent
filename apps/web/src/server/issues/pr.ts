import "server-only";

import { execFile } from "node:child_process";
import { promisify } from "node:util";

import { ApiError } from "@/lib/api";
import type {
  CreatePrInput,
  CreatePullRequestAccepted,
} from "@/lib/validations/issue-schema";
import type { PullRequestDTO } from "@/lib/validations/pull-request-schema";
import { getValidGithubAccessToken } from "@/server/projects/github/access-token";
import { findProjectById } from "@/server/projects/project.repository";
import {
  ensureIssueWorktree,
  issueBranchName,
} from "@/server/sessions/worktree";

import { refreshIssueAgentSnapshot } from "./issue.service";
import { findIssueById, updateIssue } from "./issue.repository";

const execFileP = promisify(execFile);

const MAX_BUFFER = 8 * 1024 * 1024;

export async function createPullRequest(
  issueId: string,
  input: CreatePrInput,
): Promise<CreatePullRequestAccepted> {
  const issue = await findIssueById(issueId);
  if (!issue) throw ApiError.notFound("Issue not found");
  const project = await findProjectById(issue.projectId);
  if (!project) throw ApiError.notFound("Project not found");

  await markPrCreationPending(issueId);
  void runCreatePullRequestJob(issueId, input);
  return { status: "pending" };
}

async function runCreatePullRequestJob(
  issueId: string,
  input: CreatePrInput,
): Promise<void> {
  try {
    const issue = await findIssueById(issueId);
    if (!issue) return;
    const project = await findProjectById(issue.projectId);
    if (!project) return;

    const worktreePath = await ensureIssueWorktree({
      repoPath: project.repoPath,
      issueKey: issue.key,
    });
    const branchName = issueBranchName(issue.key);

    // Roll any pending edits in the worktree into a commit so the push
    // below actually ships them. The PR title doubles as the commit
    // subject — it's the same one-liner the user already typed.
    await autoCommitWorktreeChanges(worktreePath, input.title);

    try {
      await execFileP(
        "git",
        ["-C", worktreePath, "push", "-u", "origin", branchName],
        { encoding: "utf8", maxBuffer: MAX_BUFFER },
      );
    } catch (err) {
      const stderr = extractStderr(err);
      if (isMissingBinary(stderr, "git")) {
        throw new Error("git is not installed on the server");
      }
      throw new Error(`git push failed: ${stderr.trim()}`);
    }

    const args = ["pr", "create", "--title", input.title];
    args.push("--body", input.body ?? "");
    if (input.draft) args.push("--draft");
    if (input.base) args.push("--base", input.base);

    let stdout: string;
    try {
      const result = await execFileP("gh", args, {
        cwd: worktreePath,
        encoding: "utf8",
        maxBuffer: MAX_BUFFER,
      });
      stdout = result.stdout;
    } catch (err) {
      const stderr = extractStderr(err);
      if (isMissingBinary(stderr, "gh")) {
        throw new Error(
          "gh CLI is not installed on the server. Install it from https://cli.github.com/",
        );
      }
      if (/not (logged in|authenticated)/i.test(stderr)) {
        throw new Error(
          "gh CLI is not authenticated. Run `gh auth login` on the server.",
        );
      }
      throw new Error(`gh pr create failed: ${stderr.trim()}`);
    }

    const url = extractPrUrl(stdout);
    if (!url) {
      throw new Error(
        `gh pr create succeeded but no PR URL was returned: ${stdout.trim()}`,
      );
    }
    await finalizePullRequest(issueId, url);
  } catch (err) {
    await failPullRequestCreation(issueId, err);
  }
}

/**
 * Mark the issue's PR-creation job as `pending` and broadcast the update
 * so the UI flips into a spinner immediately. Shared by the in-process
 * orchestrator and the ws-rpc adapter — both need to do this before
 * kicking the actual git work onto a background promise.
 */
export async function markPrCreationPending(issueId: string): Promise<void> {
  const updated = await updateIssue(issueId, {
    prCreationStatus: "pending",
    prCreationError: null,
  });
  if (!updated) return;
  await refreshIssueAgentSnapshot(issueId);
}

/**
 * Persist the PR URL on the issue row, reset the creation status, and
 * broadcast an `issue.updated` event. Shared between the in-process
 * runner and the ws-rpc adapter so the UI sees the final URL via the
 * standard project-issues stream.
 */
export async function finalizePullRequest(
  issueId: string,
  url: string,
): Promise<void> {
  const updated = await updateIssue(issueId, {
    prUrl: url,
    prCreationStatus: "idle",
    prCreationError: null,
  });
  if (!updated) return;
  await refreshIssueAgentSnapshot(issueId);
}

/**
 * Record a failed `gh pr create` attempt so the UI can surface the
 * reason inline next to the button. Shared with the ws-rpc adapter.
 */
export async function failPullRequestCreation(
  issueId: string,
  err: unknown,
): Promise<void> {
  const message = err instanceof Error ? err.message : String(err);
  const updated = await updateIssue(issueId, {
    prCreationStatus: "failed",
    prCreationError: message,
  });
  if (!updated) return;
  await refreshIssueAgentSnapshot(issueId);
}

async function autoCommitWorktreeChanges(
  worktreePath: string,
  prTitle: string,
): Promise<void> {
  let porcelain = "";
  try {
    const { stdout } = await execFileP(
      "git",
      ["-C", worktreePath, "status", "--porcelain"],
      { encoding: "utf8", maxBuffer: MAX_BUFFER },
    );
    porcelain = stdout;
  } catch {
    return;
  }
  if (!porcelain.trim()) return;

  try {
    await execFileP("git", ["-C", worktreePath, "add", "-A"], {
      encoding: "utf8",
      maxBuffer: MAX_BUFFER,
    });
    await execFileP(
      "git",
      ["-C", worktreePath, "commit", "-m", prTitle],
      { encoding: "utf8", maxBuffer: MAX_BUFFER },
    );
  } catch (err) {
    const stderr = extractStderr(err);
    if (
      stderr.includes("nothing to commit") ||
      stderr.includes("no changes added to commit")
    ) {
      return;
    }
    throw new Error(`auto-commit failed: ${stderr.trim()}`);
  }
}

function extractPrUrl(stdout: string): string | null {
  const match = stdout.match(/https:\/\/github\.com\/[^\s]+\/pull\/\d+/);
  return match ? match[0] : null;
}

function isMissingBinary(stderr: string, name: string): boolean {
  return stderr.includes("ENOENT") && stderr.includes(name);
}

function extractStderr(err: unknown): string {
  if (err && typeof err === "object" && "stderr" in err) {
    const s = (err as { stderr?: unknown }).stderr;
    if (typeof s === "string") return s;
    if (s instanceof Buffer) return s.toString("utf8");
  }
  return err instanceof Error ? err.message : String(err);
}

export async function getIssuePullRequest(
  issueId: string,
): Promise<PullRequestDTO | null> {
  const issue = await findIssueById(issueId);
  if (!issue?.prUrl) return null;

  const project = await findProjectById(issue.projectId);
  if (!project?.githubAccessToken) return null;

  const match = issue.prUrl.match(
    /github\.com\/([^/]+)\/([^/]+)\/pull\/(\d+)/,
  );
  if (!match) return null;

  const [, owner, repo, prNumber] = match;
  let accessToken: string;
  try {
    accessToken = await getValidGithubAccessToken(project);
  } catch {
    return null;
  }

  const res = await fetch(
    `https://api.github.com/repos/${owner}/${repo}/pulls/${prNumber}`,
    {
      headers: {
        Authorization: `Bearer ${accessToken}`,
        Accept: "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
      },
    },
  );

  if (!res.ok) return null;

  const pr = (await res.json()) as {
    id: number;
    number: number;
    title: string;
    state: "open" | "closed";
    draft: boolean;
    html_url: string;
    user: { login: string; avatar_url: string } | null;
    base: { ref: string };
    head: { ref: string };
    created_at: string;
    updated_at: string;
    closed_at: string | null;
    merged_at: string | null;
  };

  return {
    id: pr.id,
    number: pr.number,
    title: pr.title,
    state: pr.merged_at
      ? "merged"
      : pr.state === "closed"
        ? "closed"
        : pr.draft
          ? "draft"
          : "open",
    url: pr.html_url,
    authorLogin: pr.user?.login ?? null,
    authorAvatarUrl: pr.user?.avatar_url ?? null,
    baseBranch: pr.base.ref,
    headBranch: pr.head.ref,
    createdAt: pr.created_at,
    updatedAt: pr.updated_at,
    closedAt: pr.closed_at,
    mergedAt: pr.merged_at,
  };
}
