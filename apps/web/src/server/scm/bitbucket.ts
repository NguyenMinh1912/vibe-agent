import "server-only";

import {
  BitbucketClient,
  isScmError,
  resolveBitbucketAuth,
  ScmError,
} from "@vibe/scm";

import { ApiError } from "@/lib/api";
import type {
  ListProjectPullRequestsQuery,
  MergePullRequestInput,
  PullRequestDTO,
} from "@/lib/validations/pull-request-schema";

import type { GitProvider, ProviderCreatePrInput } from "./provider";

const BB_CRED_HINT =
  "Add a Bitbucket Access Token in this project's settings (Integrations → " +
  "Bitbucket Cloud), or set BITBUCKET_ACCESS_TOKEN on the host. Tokens are " +
  "sent as a Bearer credential and need Pull requests: Write scope.";

export function createBitbucketProvider(args: {
  repoPath: string;
  host: string;
  workspace: string;
  repoSlug: string;
  /** Per-project Access Token; takes precedence when set. */
  fallbackToken?: string | null;
}): GitProvider {
  const { repoPath, host, workspace, repoSlug, fallbackToken } = args;

  async function client(): Promise<BitbucketClient> {
    const auth = await resolveBitbucketAuth(repoPath, host, {
      projectToken: fallbackToken,
    });
    if (!auth) throw ApiError.unprocessable(`No Bitbucket credentials. ${BB_CRED_HINT}`);
    return new BitbucketClient({ workspace, repoSlug, auth });
  }

  return {
    provider: "bitbucket",

    async createPullRequest(
      input: ProviderCreatePrInput,
    ): Promise<{ url: string }> {
      const bb = await client();
      try {
        return await bb.createPullRequest({
          title: input.title,
          body: input.body,
          headBranch: input.branchName,
          baseBranch: input.base,
          draft: input.draft,
        });
      } catch (err) {
        throw toApiError(err);
      }
    },

    async getPullRequest(prNumber: number): Promise<PullRequestDTO | null> {
      const bb = await client();
      try {
        return await bb.getPullRequest(prNumber);
      } catch (err) {
        if (isScmError(err) && err.kind === "not_found") return null;
        throw toApiError(err);
      }
    },

    async listPullRequests(
      query: ListProjectPullRequestsQuery,
    ): Promise<{ items: PullRequestDTO[]; total: number }> {
      const bb = await client();
      try {
        return await bb.listPullRequests({
          state: query.state,
          page: query.page,
          pageSize: query.pageSize,
        });
      } catch (err) {
        throw toApiError(err);
      }
    },

    async mergePullRequest(
      prNumber: number,
      input: MergePullRequestInput,
    ): Promise<void> {
      const bb = await client();
      try {
        await bb.mergePullRequest(prNumber, input.mergeMethod);
      } catch (err) {
        throw toApiError(err);
      }
    },

    parsePrUrl(url: string): number | null {
      const match = url.match(
        /bitbucket\.org\/[^/]+\/[^/]+\/pull-requests\/(\d+)/,
      );
      return match ? Number(match[1]) : null;
    },
  };
}

/** Translate a framework-neutral {@link ScmError} into an `ApiError`. */
function toApiError(err: unknown): ApiError {
  if (err instanceof ApiError) return err;
  if (!isScmError(err)) {
    const message = err instanceof Error ? err.message : String(err);
    return ApiError.unprocessable(`Bitbucket request failed: ${message}`, undefined, {
      cause: err,
    });
  }
  const scm: ScmError = err;
  switch (scm.kind) {
    case "not_found":
      return ApiError.notFound(scm.message, { cause: scm });
    case "auth":
      return ApiError.unprocessable(`${scm.message} ${BB_CRED_HINT}`, undefined, {
        cause: scm,
      });
    default:
      return ApiError.unprocessable(scm.message, undefined, { cause: scm });
  }
}
