import type { ScmPullRequest, ScmPullRequestState } from "../types";
import type { BitbucketPullRequest } from "./payloads";

function mapState(state: string, draft: boolean | undefined): ScmPullRequestState {
  const s = state.toUpperCase();
  if (s === "MERGED") return "merged";
  if (s === "DECLINED" || s === "SUPERSEDED") return "closed";
  if (draft) return "draft";
  return "open";
}

/** Map a Bitbucket Cloud pull request payload to the neutral DTO. */
export function toScmPullRequest(pr: BitbucketPullRequest): ScmPullRequest {
  const s = pr.state.toUpperCase();
  const updated = pr.updated_on ?? pr.created_on ?? "";
  const isMerged = s === "MERGED";
  const isClosed = isMerged || s === "DECLINED" || s === "SUPERSEDED";

  return {
    // Bitbucket has no separate PR number — the `id` is the number.
    id: pr.id,
    number: pr.id,
    title: pr.title,
    state: mapState(pr.state, pr.draft),
    url: pr.links?.html?.href ?? "",
    authorLogin: pr.author?.display_name ?? pr.author?.nickname ?? null,
    authorAvatarUrl: pr.author?.links?.avatar?.href ?? null,
    baseBranch: pr.destination?.branch?.name ?? "",
    headBranch: pr.source?.branch?.name ?? "",
    createdAt: pr.created_on ?? "",
    updatedAt: updated,
    // Bitbucket doesn't expose explicit closed/merged timestamps on the
    // PR payload; approximate from state + updated_on (parity with the
    // GitHub DTO, which always has both set on a merged PR).
    closedAt: isClosed ? updated : null,
    mergedAt: isMerged ? updated : null,
  };
}
