import { GitError } from "simple-git";

import type {
  ListBranchesRequest,
  ListBranchesResponse,
} from "@vibe/host-protocol";

import { HostError } from "./lib/error";
import { createGit } from "./lib/git";

/**
 * List the branches in a repo so the UI can offer a worktree base branch
 * picker. Returns local + remote (origin) branch names, de-duplicated and
 * sorted, with the per-issue `vibe/*` worktree branches and the dangling
 * `HEAD` pointers filtered out.
 */
export async function listRepoBranches(
  input: ListBranchesRequest,
): Promise<ListBranchesResponse> {
  const git = createGit(input.repoPath);
  try {
    const summary = await git.branch(["-a"]);
    const names = new Set<string>();
    for (const raw of summary.all) {
      let name = raw;
      if (name.startsWith("remotes/")) name = name.slice("remotes/".length);
      if (name.startsWith("origin/")) name = name.slice("origin/".length);
      if (name === "HEAD" || name.endsWith("/HEAD")) continue;
      if (name.startsWith("vibe/")) continue; // per-issue worktree branches
      if (name.length > 0) names.add(name);
    }
    const currentBranch = summary.current || null;
    return { branches: [...names].sort(), currentBranch };
  } catch (err) {
    const msg = err instanceof GitError ? err.message : String(err);
    if (msg.includes("ENOENT") && msg.includes("git")) {
      throw HostError.unprocessable("git is not installed on the server");
    }
    throw HostError.unprocessable(`git branch listing failed: ${msg.trim()}`);
  }
}
