import type { BitbucketAuth } from "./bitbucket/client";

export interface ResolveBitbucketAuthOptions {
  /**
   * A per-project Bitbucket Access Token. When set it takes precedence over
   * the host env: it's the explicit credential a user adds in project
   * settings, and the only way an SSH-`origin` project can drive REST PR
   * operations. Sent as a **Bearer** token (a workspace/project/repository
   * Access Token).
   */
  projectToken?: string | null;
  env?: NodeJS.ProcessEnv;
}

/**
 * Resolve Bitbucket Cloud REST credentials for a project. Tries, in
 * order:
 *   1. The per-project Access Token from project settings, when set.
 *   2. `BITBUCKET_ACCESS_TOKEN` on the host env.
 *
 * Both authenticate as a **Bearer** Access Token — Basic auth (app
 * passwords / API tokens) is not supported. Returns `null` when nothing
 * is configured; the caller turns that into an actionable "configure
 * credentials" error.
 */
export async function resolveBitbucketAuth(
  _repoPath: string,
  _host: string,
  opts: ResolveBitbucketAuthOptions = {},
): Promise<BitbucketAuth | null> {
  const env = opts.env ?? process.env;

  const projectToken = opts.projectToken?.trim();
  if (projectToken) return { token: projectToken };

  const token = env.BITBUCKET_ACCESS_TOKEN?.trim();
  if (token) return { token };

  return null;
}
