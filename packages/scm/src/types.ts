/**
 * Provider-neutral source-control types shared by `apps/web` and
 * `apps/host`. These intentionally mirror the web `PullRequestDTO`
 * shape so a provider can return them and the web layer can hand them
 * straight back across the API boundary without re-mapping.
 */

// Provider-neutral union. Concrete providers are added here as they are
// implemented; only the ones with a working factory should appear.
export type ScmProvider = "github";

/** How the project's `origin` remote is addressed. */
export type ScmTransport = "https" | "ssh";

export interface ParsedRemote {
  provider: ScmProvider;
  /** Canonical host, e.g. `github.com`. */
  host: string;
  /** Repository owner / organisation. */
  owner: string;
  /** Repository slug (without a trailing `.git`). */
  repo: string;
  transport: ScmTransport;
}

export type ScmPullRequestState = "open" | "closed" | "merged" | "draft";

/** Structurally identical to the web `PullRequestDTO`. */
export interface ScmPullRequest {
  id: number;
  number: number;
  title: string;
  state: ScmPullRequestState;
  url: string;
  authorLogin: string | null;
  authorAvatarUrl: string | null;
  baseBranch: string;
  headBranch: string;
  createdAt: string;
  updatedAt: string;
  closedAt: string | null;
  mergedAt: string | null;
}

export interface CreatePullRequestInput {
  title: string;
  body?: string;
  /** Source branch the PR is opened from. */
  headBranch: string;
  /** Target branch; when omitted the repo's default branch is used. */
  baseBranch?: string;
  draft?: boolean;
}

/** What the application asks for; mapped to a provider-native strategy. */
export type MergeMethod = "merge" | "squash" | "rebase";

export type PullRequestStateFilter = "open" | "closed" | "all";

export interface ListPullRequestsQuery {
  state: PullRequestStateFilter;
  page: number;
  pageSize: number;
}
