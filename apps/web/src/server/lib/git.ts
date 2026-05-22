import "server-only";

import simpleGit, { type SimpleGit } from "simple-git";

/**
 * Factory that returns a SimpleGit instance scoped to `baseDir`.
 * Replaces the `git -C <path>` pattern used in execFile calls.
 *
 * `trimmed: true` so raw/revparse results come back without trailing
 * whitespace — avoids scattered `.trim()` calls at every call site.
 */
export function createGit(baseDir: string): SimpleGit {
  return simpleGit({
    baseDir,
    binary: "git",
    maxConcurrentProcesses: 4,
    trimmed: true,
  });
}
