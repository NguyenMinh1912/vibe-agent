import { execFile } from "node:child_process";

import type { BitbucketAuth } from "./bitbucket/client";

export interface GitHttpsCredential {
  username: string;
  password: string;
}

/**
 * Ask git for the HTTPS credential it already uses for `host`, via the
 * project's own credential helper (`git credential fill`). This is how
 * we reuse the app password / access token the project pushes with —
 * the same secret authenticates the Bitbucket REST API.
 *
 * `GIT_TERMINAL_PROMPT=0` ensures we never block on an interactive
 * prompt: if no helper can answer, git exits non-zero (or returns no
 * password) and we resolve `null` so the caller can fall back to env.
 */
export function resolveGitHttpsCredential(
  repoPath: string,
  host: string,
): Promise<GitHttpsCredential | null> {
  return new Promise((resolve) => {
    const child = execFile(
      "git",
      ["-C", repoPath, "credential", "fill"],
      {
        env: { ...process.env, GIT_TERMINAL_PROMPT: "0" },
        timeout: 10_000,
        encoding: "utf8",
      },
      (err, stdout) => {
        if (err) {
          resolve(null);
          return;
        }
        resolve(parseCredentialOutput(stdout));
      },
    );

    child.stdin?.end(`protocol=https\nhost=${host}\n\n`);
  });
}

function parseCredentialOutput(stdout: string): GitHttpsCredential | null {
  let username: string | undefined;
  let password: string | undefined;
  for (const line of stdout.split("\n")) {
    const eq = line.indexOf("=");
    if (eq === -1) continue;
    const key = line.slice(0, eq);
    const value = line.slice(eq + 1).replace(/\r$/, "");
    if (key === "username") username = value;
    else if (key === "password") password = value;
  }
  if (!username || !password) return null;
  return { username, password };
}

export interface ResolveBitbucketAuthOptions {
  /**
   * A per-project Bitbucket credential. When set it takes precedence over
   * every other source: it's the explicit fallback a user adds for an
   * SSH-mode project, where `git credential fill` for the HTTPS host would
   * either find nothing or return an unrelated/stale credential.
   *
   * Sent as a **Bearer** token by default (a workspace/project/repository
   * Access Token). Pair it with {@link projectTokenUsername} to switch to
   * **Basic** auth instead — see that field.
   */
  projectToken?: string | null;
  /**
   * Optional username/email that pairs with {@link projectToken} to select
   * Basic auth (`username:projectToken`) over Bearer. This is required for
   * the credentials Atlassian now issues:
   *   - **API token** (the modern replacement for app passwords) — username
   *     is your Atlassian account **email**. Bitbucket rejects API tokens
   *     sent as Bearer with "Token is invalid … or not supported for this
   *     endpoint".
   *   - **App password** (deprecated) — username is your Bitbucket account
   *     name.
   * Leave unset for an Access Token, which authenticates as a Bearer token.
   */
  projectTokenUsername?: string | null;
  env?: NodeJS.ProcessEnv;
}

/**
 * Resolve Bitbucket Cloud REST credentials for a project. Tries, in
 * order:
 *   1. The per-project token from project settings, when set — Basic
 *      (`username:token`) if a username/email accompanies it (API token /
 *      app password), otherwise Bearer (Access Token).
 *   2. The project's own HTTPS git credential (`git credential fill`).
 *   3. `BITBUCKET_ACCESS_TOKEN` (Bearer) on the host env.
 *   4. `BITBUCKET_USERNAME` + `BITBUCKET_APP_PASSWORD` (Basic) on env.
 *
 * Returns `null` when nothing is configured; the caller turns that into
 * an actionable "configure credentials" error.
 */
export async function resolveBitbucketAuth(
  repoPath: string,
  host: string,
  opts: ResolveBitbucketAuthOptions = {},
): Promise<BitbucketAuth | null> {
  const env = opts.env ?? process.env;

  const projectToken = opts.projectToken?.trim();
  if (projectToken) {
    const projectUsername = opts.projectTokenUsername?.trim();
    if (projectUsername) {
      return { kind: "basic", username: projectUsername, password: projectToken };
    }
    return { kind: "bearer", token: projectToken };
  }

  const fromGit = await resolveGitHttpsCredential(repoPath, host);
  if (fromGit) {
    return { kind: "basic", username: fromGit.username, password: fromGit.password };
  }

  const token = env.BITBUCKET_ACCESS_TOKEN?.trim();
  if (token) return { kind: "bearer", token };

  const username = env.BITBUCKET_USERNAME?.trim();
  const appPassword = env.BITBUCKET_APP_PASSWORD?.trim();
  if (username && appPassword) {
    return { kind: "basic", username, password: appPassword };
  }

  return null;
}
