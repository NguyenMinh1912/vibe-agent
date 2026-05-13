import type {
  CreatePullRequestRequest,
  CreatePullRequestResponse,
} from "@vibe/host-protocol";

import { HostError } from "./lib/error";
import { extractStderr, extractStderrTrimmed, runCommand, shellError } from "./lib/shell";

export async function createPullRequest(
  input: CreatePullRequestRequest,
): Promise<CreatePullRequestResponse> {
  const { worktreePath, branchName } = input;

  // Roll any pending edits in the worktree into a commit so the push
  // below ships them. Title doubles as the commit subject — same
  // one-liner the user already typed for the PR.
  await autoCommitWorktreeChanges(worktreePath, input.title);

  // -u sets the upstream on first push.
  try {
    await runCommand("git", [
      "-C",
      worktreePath,
      "push",
      "-u",
      "origin",
      branchName,
    ]);
  } catch (err) {
    throw shellError(err, "git", "git push failed");
  }

  const args = ["pr", "create", "--title", input.title];
  args.push("--body", input.body ?? "");
  if (input.draft) args.push("--draft");
  if (input.base) args.push("--base", input.base);

  let stdout: string;
  try {
    const result = await runCommand("gh", args, { cwd: worktreePath });
    stdout = result.stdout;
  } catch (err) {
    const stderr = extractStderr(err);
    if (stderr.includes("ENOENT") || (err as { code?: string } | null)?.code === "ENOENT") {
      throw HostError.unprocessable(
        "gh CLI is not installed on the server. Install it from https://cli.github.com/",
      );
    }
    if (/not (logged in|authenticated)/i.test(stderr)) {
      throw HostError.unprocessable(
        "gh CLI is not authenticated. Run `gh auth login` on the server.",
      );
    }
    throw HostError.unprocessable(`gh pr create failed: ${extractStderrTrimmed(err)}`);
  }

  const url = extractPrUrl(stdout);
  if (!url) {
    throw HostError.unprocessable(
      `gh pr create succeeded but no PR URL was returned: ${stdout.trim()}`,
    );
  }
  return { url };
}

async function autoCommitWorktreeChanges(
  worktreePath: string,
  prTitle: string,
): Promise<void> {
  let porcelain = "";
  try {
    const { stdout } = await runCommand("git", [
      "-C",
      worktreePath,
      "status",
      "--porcelain",
    ]);
    porcelain = stdout;
  } catch {
    return;
  }
  if (!porcelain.trim()) return;

  try {
    await runCommand("git", ["-C", worktreePath, "add", "-A"]);
    await runCommand("git", ["-C", worktreePath, "commit", "-m", prTitle]);
  } catch (err) {
    const stderr = extractStderr(err);
    if (
      stderr.includes("nothing to commit") ||
      stderr.includes("no changes added to commit")
    ) {
      return;
    }
    throw HostError.unprocessable(`auto-commit failed: ${extractStderrTrimmed(err)}`);
  }
}

function extractPrUrl(stdout: string): string | null {
  const match = stdout.match(/https:\/\/github\.com\/[^\s]+\/pull\/\d+/);
  return match ? match[0] : null;
}
