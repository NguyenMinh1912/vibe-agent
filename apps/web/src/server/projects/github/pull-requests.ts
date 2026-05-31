import "server-only";

import { ApiError } from "@/lib/api";
import type {
  ListProjectPullRequestsQuery,
  MergePullRequestInput,
  PullRequestDTO,
} from "@/lib/validations/pull-request-schema";
import {
  getProjectBitbucketToken,
  getProjectBitbucketUsername,
  resolveProvider,
} from "@/server/scm";

import { findProjectById } from "../project.repository";

/**
 * Project-level pull-request operations. Provider-neutral: the concrete
 * GitHub (`gh` CLI) / Bitbucket (REST) implementation is selected from
 * the project's `origin` remote by {@link resolveProvider}.
 */

export async function listProjectPullRequests(
  projectId: string,
  query: ListProjectPullRequestsQuery,
): Promise<{ items: PullRequestDTO[]; total: number }> {
  const project = await findProjectById(projectId);
  if (!project) throw ApiError.notFound("Project not found");
  const provider = await resolveProvider(project.repoPath, {
    bitbucketToken: getProjectBitbucketToken(project),
    bitbucketUsername: getProjectBitbucketUsername(project),
  });
  return provider.listPullRequests(query);
}

export async function mergePullRequest(
  projectId: string,
  prNumber: number,
  input: MergePullRequestInput,
): Promise<void> {
  const project = await findProjectById(projectId);
  if (!project) throw ApiError.notFound("Project not found");
  const provider = await resolveProvider(project.repoPath, {
    bitbucketToken: getProjectBitbucketToken(project),
    bitbucketUsername: getProjectBitbucketUsername(project),
  });
  await provider.mergePullRequest(prNumber, input);
}
