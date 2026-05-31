import "server-only";

import { execFile } from "node:child_process";
import { promisify } from "node:util";

import { ApiError } from "@/lib/api";
import type {
  CreatePrInput,
  CreatePullRequestAccepted,
} from "@/lib/validations/issue-schema";
import type { PullRequestDTO } from "@/lib/validations/pull-request-schema";
import { createLogger } from "@/server/log";
import { findProjectById } from "@/server/projects/project.repository";
import {
  getProjectBitbucketToken,
  getProjectBitbucketUsername,
  resolveProvider,
} from "@/server/scm";
import {
  ensureIssueWorktree,
  issueBranchName,
} from "@/server/sessions/worktree";
import { extractStderr, subprocessError } from "@/server/subprocess/errors";

import { refreshIssueAgentSnapshot } from "./issue.service";
import { findIssueById, updateIssue } from "./issue.repository";

const log = createLogger("issues-pr");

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
  // The job has its own top-level try/catch that funnels failures into
  // `failPullRequestCreation`, but that call itself can throw (e.g. DB
  // down) — without this `.catch()` such a failure becomes a stray
  // unhandled rejection that leaves the issue stuck in "pending".
  // Belt-and-suspenders.
  void runCreatePullRequestJob(issueId, input).catch((err) => {
    log.error("PR creation job escaped its own catch", err, { issueId });
  });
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
      baseBranch: project.worktreeBaseBranch ?? undefined,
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
      throw subprocessError(err, { binary: "git", operation: "git push" });
    }

    const provider = await resolveProvider(project.repoPath, {
      bitbucketToken: getProjectBitbucketToken(project),
      bitbucketUsername: getProjectBitbucketUsername(project),
    });
    const { url } = await provider.createPullRequest({
      worktreePath,
      branchName,
      title: input.title,
      body: input.body,
      draft: input.draft,
      base: input.base,
    });
    await finalizePullRequest(issueId, url);
  } catch (err) {
    log.error("PR creation job failed", err, { issueId });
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
    throw subprocessError(err, { binary: "git", operation: "auto-commit" });
  }
}

export async function getIssuePullRequest(
  issueId: string,
): Promise<PullRequestDTO | null> {
  const issue = await findIssueById(issueId);
  if (!issue?.prUrl) return null;

  const project = await findProjectById(issue.projectId);
  if (!project) return null;

  // Best-effort: any failure (provider unresolved, gh/credentials
  // missing, PR gone) collapses to null so the UI just hides it.
  try {
    const provider = await resolveProvider(project.repoPath, {
      bitbucketToken: getProjectBitbucketToken(project),
      bitbucketUsername: getProjectBitbucketUsername(project),
    });
    const prNumber = provider.parsePrUrl(issue.prUrl);
    if (prNumber == null) return null;
    return await provider.getPullRequest(prNumber);
  } catch {
    return null;
  }
}
