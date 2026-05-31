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
import { extractStderr, subprocessError } from "@/server/subprocess/errors";

import { findProjectById } from "../project.repository";

const execFileP = promisify(execFile);

const MAX_BUFFER = 4 * 1024 * 1024;

const GH_AUTH_HINT =
  "gh CLI is not authenticated. Run `gh auth login` on the server.";
const GH_INSTALL_HINT = "Install it from https://cli.github.com/";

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

  const { owner, repo } = await resolveGithubRepoFromRemote(project.repoPath);

  const params = new URLSearchParams({
    state: query.state,
    per_page: String(query.pageSize),
    page: String(query.page),
    sort: "updated",
    direction: "desc",
  });

  // `--include` prepends the HTTP status line + response headers so we can
  // read the `Link` header for pagination, mirroring the old fetch flow.
  let stdout: string;
  try {
    const result = await execFileP(
      "gh",
      ["api", `repos/${owner}/${repo}/pulls?${params.toString()}`, "--include"],
      { cwd: project.repoPath, encoding: "utf8", maxBuffer: MAX_BUFFER },
    );
    stdout = result.stdout;
  } catch (err) {
    throw mapGhError(err, "list pull requests", { owner, repo });
  }

  const { linkHeader, body } = splitGhIncludeOutput(stdout);
  let payload: GithubPullRequestPayload[];
  try {
    payload = JSON.parse(body) as GithubPullRequestPayload[];
  } catch {
    throw ApiError.unprocessable("Failed to parse pull requests from gh CLI");
  }

  const items = payload.map(toPullRequestDTO);
  const total = parseTotalFromLinkHeader(
    linkHeader,
    query.page,
    query.pageSize,
    items.length,
  );

  return { items, total };
}

export async function mergePullRequest(
  projectId: string,
  prNumber: number,
  input: MergePullRequestInput,
): Promise<void> {
  const project = await findProjectById(projectId);
  if (!project) throw ApiError.notFound("Project not found");

  const { owner, repo } = await resolveGithubRepoFromRemote(project.repoPath);
  const methodFlag =
    input.mergeMethod === "squash"
      ? "--squash"
      : input.mergeMethod === "rebase"
        ? "--rebase"
        : "--merge";

  try {
    await execFileP(
      "gh",
      [
        "pr",
        "merge",
        String(prNumber),
        "--repo",
        `${owner}/${repo}`,
        methodFlag,
      ],
      { cwd: project.repoPath, encoding: "utf8", maxBuffer: MAX_BUFFER },
    );
  } catch (err) {
    const stderr = extractStderr(err);
    if (/not mergeable|not in a mergeable state/i.test(stderr)) {
      throw ApiError.unprocessable("Pull request is not mergeable", undefined, {
        cause: err,
      });
    }
    throw mapGhError(err, "merge pull request", { owner, repo });
  }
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

// `gh api --include` writes the status line + headers, a blank line, then the
// JSON body. Split on the first blank line; pull the `Link` header value out
// of the header block for pagination.
function splitGhIncludeOutput(stdout: string): {
  linkHeader: string | null;
  body: string;
} {
  const match = stdout.match(/\r?\n\r?\n/);
  if (!match || match.index === undefined) {
    return { linkHeader: null, body: stdout };
  }
  const headerBlock = stdout.slice(0, match.index);
  const body = stdout.slice(match.index + match[0].length);
  const linkMatch = headerBlock.match(/^link:\s*(.+)$/im);
  return { linkHeader: linkMatch ? linkMatch[1].trim() : null, body };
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

// Maps a failed `gh` invocation to the closest ApiError. A missing repo /
// 404 becomes notFound; everything else (missing binary, auth, generic)
// flows through the shared subprocess classifier with gh-specific hints.
function mapGhError(
  err: unknown,
  operation: string,
  repo: { owner: string; repo: string },
): ApiError {
  const stderr = extractStderr(err);
  if (
    /HTTP 404|Could not resolve to a Repository|Not Found/i.test(stderr)
  ) {
    return ApiError.notFound(
      `GitHub repository ${repo.owner}/${repo.repo} not found or not accessible with the server's gh CLI`,
      { cause: err },
    );
  }
  return subprocessError(err, {
    binary: "gh",
    operation,
    installHint: GH_INSTALL_HINT,
    authHint: GH_AUTH_HINT,
  });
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
