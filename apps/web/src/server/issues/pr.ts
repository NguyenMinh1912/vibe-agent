import "server-only";

import { execFile } from "node:child_process";
import { promisify } from "node:util";

import { ApiError } from "@/lib/api";
import type { CreatePrInput } from "@/lib/validations/issue-schema";
import type { PullRequestDTO } from "@/lib/validations/pull-request-schema";
import { getValidGithubAccessToken } from "@/server/projects/github/access-token";
import { findProjectById } from "@/server/projects/project.repository";
import {
  ensureIssueWorktree,
  issueBranchName,
} from "@/server/sessions/worktree";

import { findLatestAgentSessionByIssue } from "@/server/sessions/session.repository";

import { publishIssueEvent } from "./issue.events";
import { findIssueById, updateIssue } from "./issue.repository";

const execFileP = promisify(execFile);

const MAX_BUFFER = 8 * 1024 * 1024;

export type CreatePullRequestResult = {
  url: string;
};

export async function createPullRequest(
  issueId: string,
  input: CreatePrInput,
): Promise<CreatePullRequestResult> {
  const issue = await findIssueById(issueId);
  if (!issue) throw ApiError.notFound("Issue not found");
  const project = await findProjectById(issue.projectId);
  if (!project) throw ApiError.notFound("Project not found");

  const worktreePath = await ensureIssueWorktree({
    repoPath: project.repoPath,
    issueKey: issue.key,
  });
  const branchName = issueBranchName(issue.key);

  // Push the branch so gh can target it. -u sets the upstream on first push.
  try {
    await execFileP(
      "git",
      ["-C", worktreePath, "push", "-u", "origin", branchName],
      { encoding: "utf8", maxBuffer: MAX_BUFFER },
    );
  } catch (err) {
    const stderr = extractStderr(err);
    if (isMissingBinary(stderr, "git")) {
      throw ApiError.unprocessable("git is not installed on the server");
    }
    throw ApiError.unprocessable(`git push failed: ${stderr.trim()}`);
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
      throw ApiError.unprocessable(
        "gh CLI is not installed on the server. Install it from https://cli.github.com/",
      );
    }
    if (/not (logged in|authenticated)/i.test(stderr)) {
      throw ApiError.unprocessable(
        "gh CLI is not authenticated. Run `gh auth login` on the server.",
      );
    }
    throw ApiError.unprocessable(`gh pr create failed: ${stderr.trim()}`);
  }

  const url = extractPrUrl(stdout);
  if (!url) {
    throw ApiError.unprocessable(
      `gh pr create succeeded but no PR URL was returned: ${stdout.trim()}`,
    );
  }
  await finalizePullRequest(issueId, url);
  return { url };
}

/**
 * Persist the PR URL on the issue row and broadcast an `issue.updated`
 * event. Shared between the in-process `createPullRequest` above and the
 * HTTP HostClient impl that delegates the actual git/gh work to the host
 * service — both still need the DB write and the live UI refresh.
 */
export async function finalizePullRequest(
  issueId: string,
  url: string,
): Promise<void> {
  const updated = await updateIssue(issueId, { prUrl: url });
  if (!updated) return;
  const agent = await findLatestAgentSessionByIssue(updated.id);
  publishIssueEvent(updated.projectId, {
    type: "issue.updated",
    issue: {
      id: updated.id,
      projectId: updated.projectId,
      key: updated.key,
      title: updated.title,
      description: updated.description,
      kind: updated.kind,
      status: updated.status,
      priority: updated.priority,
      typeId: updated.typeId ?? null,
      prUrl: updated.prUrl,
      agent: agent
        ? {
            status: agent.agentRunStatus,
            currentTask: agent.currentTask,
            updatedAt: agent.updatedAt.toISOString(),
          }
        : null,
      createdAt: updated.createdAt.toISOString(),
      updatedAt: updated.updatedAt.toISOString(),
    },
  });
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
