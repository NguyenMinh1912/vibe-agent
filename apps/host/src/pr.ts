import { execFile } from "node:child_process";
import { promisify } from "node:util";

import type {
  CreatePullRequestRequest,
  CreatePullRequestResponse,
} from "@vibe/host-protocol";

import { HostError } from "./lib/error";

const execFileP = promisify(execFile);
const MAX_BUFFER = 8 * 1024 * 1024;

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
    await execFileP(
      "git",
      ["-C", worktreePath, "push", "-u", "origin", branchName],
      { encoding: "utf8", maxBuffer: MAX_BUFFER },
    );
  } catch (err) {
    const stderr = extractStderr(err);
    if (isMissingBinary(stderr, "git")) {
      throw HostError.unprocessable("git is not installed on the server");
    }
    throw HostError.unprocessable(`git push failed: ${stderr.trim()}`);
  }

  const args = ["pr", "create", "--title", input.title];
  args.push("--body", input.body ?? "");
  if (input.draft) args.push("--draft");
  if (input.base) args.push("--base", input.base);

  let stdout: string;
  try {
    const result = await execFileP("gh", args, {
      cwd: worktreePath,
      encoding: "utf8",
      maxBuffer: MAX_BUFFER,
    });
    stdout = result.stdout;
  } catch (err) {
    const stderr = extractStderr(err);
    if (isMissingBinary(stderr, "gh")) {
      throw HostError.unprocessable(
        "gh CLI is not installed on the server. Install it from https://cli.github.com/",
      );
    }
    if (/not (logged in|authenticated)/i.test(stderr)) {
      throw HostError.unprocessable(
        "gh CLI is not authenticated. Run `gh auth login` on the server.",
      );
    }
    throw HostError.unprocessable(`gh pr create failed: ${stderr.trim()}`);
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
    const { stdout } = await execFileP(
      "git",
      ["-C", worktreePath, "status", "--porcelain"],
      { encoding: "utf8", maxBuffer: MAX_BUFFER },
    );
    porcelain = stdout;
  } catch {
    return;
  }
  if (!porcelain.trim()) return;

  try {
    await execFileP("git", ["-C", worktreePath, "add", "-A"], {
      encoding: "utf8",
      maxBuffer: MAX_BUFFER,
    });
    await execFileP(
      "git",
      ["-C", worktreePath, "commit", "-m", prTitle],
      { encoding: "utf8", maxBuffer: MAX_BUFFER },
    );
  } catch (err) {
    const stderr = extractStderr(err);
    if (
      stderr.includes("nothing to commit") ||
      stderr.includes("no changes added to commit")
    ) {
      return;
    }
    throw HostError.unprocessable(`auto-commit failed: ${stderr.trim()}`);
  }
}

function extractPrUrl(stdout: string): string | null {
  const match = stdout.match(/https:\/\/github\.com\/[^\s]+\/pull\/\d+/);
  return match ? match[0] : null;
}

function isMissingBinary(stderr: string, name: string): boolean {
  return stderr.includes("ENOENT") && stderr.includes(name);
}

function extractStderr(err: unknown): string {
  if (err && typeof err === "object" && "stderr" in err) {
    const s = (err as { stderr?: unknown }).stderr;
    if (typeof s === "string") return s;
    if (s instanceof Buffer) return s.toString("utf8");
  }
  return err instanceof Error ? err.message : String(err);
}
