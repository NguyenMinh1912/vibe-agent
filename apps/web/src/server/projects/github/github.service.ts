import "server-only";

import { ApiError } from "@/lib/api";
import type { Project } from "@/lib/db/schema/projects";
import type { GithubConnectionDTO } from "@/lib/validations/project-schema";
import { encryptString } from "@/server/security/crypto";

import { findProjectById, updateProject } from "../project.repository";

import {
  buildCallbackRedirectUri,
  exchangeCode,
  fetchAuthenticatedUser,
  getGithubAppConfig,
} from "./oauth";

export function toGithubConnectionDTO(row: Project): GithubConnectionDTO {
  if (!row.githubConnectedAt || !row.githubAccountLogin) {
    return {
      connected: false,
      accountLogin: null,
      accountType: null,
      connectedAt: null,
    };
  }
  const type = row.githubAccountType;
  return {
    connected: true,
    accountLogin: row.githubAccountLogin,
    accountType: type === "Organization" ? "Organization" : "User",
    connectedAt: row.githubConnectedAt.toISOString(),
  };
}

export async function connectProjectFromCallback(args: {
  projectId: string;
  code: string;
}): Promise<void> {
  const project = await findProjectById(args.projectId);
  if (!project) throw ApiError.notFound("Project not found");

  const cfg = getGithubAppConfig();
  const redirectUri = buildCallbackRedirectUri();

  const token = await exchangeCode({
    clientId: cfg.clientId,
    clientSecret: cfg.clientSecret,
    code: args.code,
    redirectUri,
  });

  const user = await fetchAuthenticatedUser(token.accessToken);

  await updateProject(args.projectId, {
    githubAccountLogin: user.login,
    githubAccountId: user.id,
    githubAccountType: user.type,
    githubAccessToken: encryptString(token.accessToken),
    githubRefreshToken: token.refreshToken
      ? encryptString(token.refreshToken)
      : null,
    githubTokenExpiresAt: token.expiresAt,
    githubConnectedAt: new Date(),
  });
}

export async function disconnectProject(projectId: string): Promise<void> {
  const project = await findProjectById(projectId);
  if (!project) throw ApiError.notFound("Project not found");
  await updateProject(projectId, {
    githubAccountLogin: null,
    githubAccountId: null,
    githubAccountType: null,
    githubAccessToken: null,
    githubRefreshToken: null,
    githubTokenExpiresAt: null,
    githubConnectedAt: null,
    githubInstallationId: null,
  });
}
