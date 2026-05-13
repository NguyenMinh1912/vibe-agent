import "server-only";

import { ApiError } from "@/lib/api";
import type { Project } from "@/lib/db/schema/projects";
import { decryptString, encryptString } from "@/server/security/crypto";

import { findProjectById, updateProject } from "../project.repository";

import {
  GithubRefreshTokenInvalidError,
  getGithubAppConfig,
  refreshAccessToken,
} from "./oauth";

// Refresh a few minutes before the stored expiry so a long-running
// request can't have its token expire mid-flight.
const REFRESH_LEAD_MS = 2 * 60_000;

// Coalesce concurrent refreshes for the same project so we don't burn the
// refresh token (GitHub invalidates it after one use). Cross-process races
// are still possible behind a load balancer — those are handled by
// re-reading the row when a refresh fails with invalid_grant.
const inflightRefreshes = new Map<string, Promise<string>>();

export async function getValidGithubAccessToken(
  project: Project,
): Promise<string> {
  if (!project.githubAccessToken || !project.githubConnectedAt) {
    throw ApiError.unprocessable("Project is not connected to GitHub");
  }

  if (!shouldRefresh(project)) {
    return decryptString(project.githubAccessToken);
  }

  if (!project.githubRefreshToken) {
    // Token has an expiry but no refresh token (legacy OAuth App style).
    // Nothing we can do — surface the existing reconnect message.
    throw ApiError.unprocessable(
      "GitHub access token has expired. Reconnect the project to refresh access.",
    );
  }

  const projectId = project.id;
  let inflight = inflightRefreshes.get(projectId);
  if (!inflight) {
    inflight = runRefresh(project).finally(() => {
      inflightRefreshes.delete(projectId);
    });
    inflightRefreshes.set(projectId, inflight);
  }
  return inflight;
}

function shouldRefresh(project: Project): boolean {
  if (!project.githubTokenExpiresAt) return false;
  return project.githubTokenExpiresAt.getTime() - Date.now() <= REFRESH_LEAD_MS;
}

async function runRefresh(project: Project): Promise<string> {
  const cfg = getGithubAppConfig();
  const refreshTokenPlain = decryptString(project.githubRefreshToken!);

  try {
    const refreshed = await refreshAccessToken({
      clientId: cfg.clientId,
      clientSecret: cfg.clientSecret,
      refreshToken: refreshTokenPlain,
    });

    await updateProject(project.id, {
      githubAccessToken: encryptString(refreshed.accessToken),
      githubRefreshToken: refreshed.refreshToken
        ? encryptString(refreshed.refreshToken)
        : project.githubRefreshToken,
      githubTokenExpiresAt: refreshed.expiresAt,
    });

    return refreshed.accessToken;
  } catch (err) {
    if (err instanceof GithubRefreshTokenInvalidError) {
      // Two paths land here: (a) the refresh token genuinely expired or
      // was revoked, or (b) another process refreshed first and rotated
      // it out from under us. Re-read to disambiguate before forcing the
      // user to reconnect.
      const fresh = await findProjectById(project.id);
      if (
        fresh?.githubAccessToken &&
        fresh.githubRefreshToken !== project.githubRefreshToken &&
        !shouldRefresh(fresh)
      ) {
        return decryptString(fresh.githubAccessToken);
      }
      throw ApiError.unprocessable(
        "GitHub refresh token is no longer valid. Reconnect the project to restore access.",
      );
    }
    throw err;
  }
}
