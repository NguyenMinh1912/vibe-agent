import "server-only";

import { execFile } from "node:child_process";
import { promisify } from "node:util";

import { ApiError } from "@/lib/api";
import type {
  ListProjectPullRequestsQuery,
  MergePullRequestInput,
  PullRequestDTO,
  PullRequestStateDTO,
} from "@/lib/validations/pull-request-schema";
import { findProjectById } from "../project.repository";

import { getValidGithubAccessToken } from "./access-token";

const execFileP = promisify(execFile);

const MAX_BUFFER = 4 * 1024 * 1024;

type GithubUserRef = {
  login: string;
  avatar_url: string;
} | null;

type GithubPullRequestPayload = {
  id: number;
  number: number;
  title: string;
  state: "open" | "closed";
  draft: boolean;
  html_url: string;
  user: GithubUserRef;
  base: { ref: string };
  head: { ref: string };
  created_at: string;
  updated_at: string;
  closed_at: string | null;
  merged_at: string | null;
};

export async function listProjectPullRequests(
  projectId: string,
  query: ListProjectPullRequestsQuery,
): Promise<{ items: PullRequestDTO[]; total: number }> {
  const project = await findProjectById(projectId);
  if (!project) throw ApiError.notFound("Project not found");

  if (!project.githubAccessToken || !project.githubConnectedAt) {
    throw ApiError.unprocessable("Project is not connected to GitHub");
  }

  const { owner, repo } = await resolveGithubRepoFromRemote(project.repoPath);
  const accessToken = await getValidGithubAccessToken(project);

  const url = new URL(`https://api.github.com/repos/${owner}/${repo}/pulls`);
  url.searchParams.set("state", query.state);
  url.searchParams.set("per_page", String(query.pageSize));
  url.searchParams.set("page", String(query.page));
  url.searchParams.set("sort", "updated");
  url.searchParams.set("direction", "desc");

  const res = await fetch(url, {
    headers: {
      Authorization: `Bearer ${accessToken}`,
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
    },
  });

  if (res.status === 404) {
    throw ApiError.notFound(
      `GitHub repository ${owner}/${repo} not found or not accessible with the connected account`,
    );
  }
  if (res.status === 401 || res.status === 403) {
    throw ApiError.unprocessable(
      "GitHub rejected the connected token. Reconnect the project to refresh access.",
    );
  }
  if (!res.ok) {
    throw ApiError.unprocessable(
      `Failed to load pull requests from GitHub (${res.status})`,
    );
  }

  const payload = (await res.json()) as GithubPullRequestPayload[];
  const items = payload.map(toPullRequestDTO);
  const total = parseTotalFromLinkHeader(
    res.headers.get("link"),
    query.page,
    query.pageSize,
    items.length,
  );

  return { items, total };
}

function toPullRequestDTO(pr: GithubPullRequestPayload): PullRequestDTO {
  return {
    id: pr.id,
    number: pr.number,
    title: pr.title,
    state: derivePullRequestState(pr),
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

function derivePullRequestState(
  pr: GithubPullRequestPayload,
): PullRequestStateDTO {
  if (pr.merged_at) return "merged";
  if (pr.state === "closed") return "closed";
  if (pr.draft) return "draft";
  return "open";
}

// GitHub paginates with `Link` headers — extract the `last` page to derive
// total. When there is no `last` link this is the only/last page, so the
// total is `(page - 1) * pageSize + items.length`.
function parseTotalFromLinkHeader(
  link: string | null,
  page: number,
  pageSize: number,
  itemCount: number,
): number {
  const partial = (page - 1) * pageSize + itemCount;
  if (!link) return partial;
  const match = link.match(/<([^>]+)>;\s*rel="last"/);
  if (!match) return partial;
  try {
    const lastUrl = new URL(match[1]);
    const lastPage = Number(lastUrl.searchParams.get("page"));
    if (!Number.isFinite(lastPage) || lastPage <= 0) return partial;
    if (lastPage === page) return partial;
    return lastPage * pageSize;
  } catch {
    return partial;
  }
}

async function resolveGithubRepoFromRemote(
  repoPath: string,
): Promise<{ owner: string; repo: string }> {
  let stdout: string;
  try {
    const result = await execFileP(
      "git",
      ["-C", repoPath, "remote", "get-url", "origin"],
      { encoding: "utf8", maxBuffer: MAX_BUFFER },
    );
    stdout = result.stdout.trim();
  } catch {
    throw ApiError.unprocessable(
      "Failed to read git remote URL for this project. Ensure the repo has an 'origin' remote pointing to GitHub.",
    );
  }
  const parsed = parseGithubRemoteUrl(stdout);
  if (!parsed) {
    throw ApiError.unprocessable(
      `Repository origin '${stdout}' is not a recognised GitHub URL`,
    );
  }
  return parsed;
}

export async function mergePullRequest(
  projectId: string,
  prNumber: number,
  input: MergePullRequestInput,
): Promise<void> {
  const project = await findProjectById(projectId);
  if (!project) throw ApiError.notFound("Project not found");

  if (!project.githubAccessToken || !project.githubConnectedAt) {
    throw ApiError.unprocessable("Project is not connected to GitHub");
  }

  const { owner, repo } = await resolveGithubRepoFromRemote(project.repoPath);
  const accessToken = await getValidGithubAccessToken(project);

  const res = await fetch(
    `https://api.github.com/repos/${owner}/${repo}/pulls/${prNumber}/merge`,
    {
      method: "PUT",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        Accept: "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ merge_method: input.mergeMethod }),
    },
  );

  if (res.status === 404) {
    throw ApiError.notFound("Pull request not found");
  }
  if (res.status === 405) {
    throw ApiError.unprocessable("Pull request is not mergeable");
  }
  if (res.status === 409) {
    throw ApiError.unprocessable(
      "Head branch was modified. Review and try the merge again.",
    );
  }
  if (res.status === 401 || res.status === 403) {
    throw ApiError.unprocessable(
      "GitHub rejected the connected token. Reconnect the project to refresh access.",
    );
  }
  if (!res.ok) {
    throw ApiError.unprocessable(
      `Failed to merge pull request (${res.status})`,
    );
  }
}

function parseGithubRemoteUrl(
  url: string,
): { owner: string; repo: string } | null {
  const ssh = url.match(/^git@github\.com:([^/]+)\/(.+?)(?:\.git)?\/?$/);
  if (ssh) return { owner: ssh[1], repo: ssh[2] };
  const https = url.match(
    /^https?:\/\/(?:[^@]+@)?github\.com\/([^/]+)\/(.+?)(?:\.git)?\/?$/,
  );
  if (https) return { owner: https[1], repo: https[2] };
  return null;
}
