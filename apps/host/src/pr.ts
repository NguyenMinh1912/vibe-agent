import {
  BitbucketClient,
  parseRemoteUrl,
  type ParsedRemote,
  resolveBitbucketAuth,
  ScmError,
} from "@vibe/scm";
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

  const remoteUrl = await readOriginUrl(worktreePath);
  const parsed = parseRemoteUrl(remoteUrl);
  if (!parsed) {
    throw HostError.unprocessable(
      `Repository origin '${remoteUrl}' is not a recognised GitHub or Bitbucket URL`,
    );
  }

  if (parsed.provider === "bitbucket") {
    return createBitbucketPr(input, parsed);
  }
  return createGithubPr(input);
}

async function createGithubPr(
  input: CreatePullRequestRequest,
): Promise<CreatePullRequestResponse> {
  const args = ["pr", "create", "--title", input.title];
  args.push("--body", input.body ?? "");
  if (input.draft) args.push("--draft");
  if (input.base) args.push("--base", input.base);

  let stdout: string;
  try {
    const result = await runCommand("gh", args, { cwd: input.worktreePath });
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

  const url = extractGithubPrUrl(stdout);
  if (!url) {
    throw HostError.unprocessable(
      `gh pr create succeeded but no PR URL was returned: ${stdout.trim()}`,
    );
  }
  return { url };
}

const BB_CRED_HINT =
  "Add a Bitbucket token in this project's settings (for an API token also " +
  "enter your Atlassian account email; an access token is used as a Bearer " +
  "token), configure an app password for bitbucket.org in git's HTTPS " +
  "credential helper (Pull requests: Write scope), or set " +
  "BITBUCKET_ACCESS_TOKEN / BITBUCKET_USERNAME + BITBUCKET_APP_PASSWORD on " +
  "the host.";

async function createBitbucketPr(
  input: CreatePullRequestRequest,
  parsed: ParsedRemote,
): Promise<CreatePullRequestResponse> {
  const projectToken = input.bitbucketToken?.trim() || null;

  // The REST API works over any transport, but an SSH `origin` has no
  // HTTPS push credential to borrow — it needs the project's fallback
  // token (VIBE-308).
  if (parsed.transport === "ssh" && !projectToken) {
    throw HostError.unprocessable(
      "Bitbucket pull-request operations over an SSH `origin` need a " +
        "fallback access token. Add one in this project's settings, switch " +
        "the remote to HTTPS, or create the PR manually.",
    );
  }

  const auth = await resolveBitbucketAuth(input.worktreePath, parsed.host, {
    projectToken,
    projectTokenUsername: input.bitbucketUsername?.trim() || null,
  });
  if (!auth) throw HostError.unprocessable(`No Bitbucket credentials. ${BB_CRED_HINT}`);

  const client = new BitbucketClient({
    workspace: parsed.owner,
    repoSlug: parsed.repo,
    auth,
  });

  try {
    return await client.createPullRequest({
      title: input.title,
      body: input.body,
      headBranch: input.branchName,
      baseBranch: input.base,
      draft: input.draft,
    });
  } catch (err) {
    if (err instanceof ScmError && err.kind === "auth") {
      throw HostError.unprocessable(`${err.message} ${BB_CRED_HINT}`);
    }
    const message = err instanceof Error ? err.message : String(err);
    throw HostError.unprocessable(`Bitbucket pull request creation failed: ${message}`);
  }
}

async function readOriginUrl(worktreePath: string): Promise<string> {
  try {
    const { stdout } = await runCommand("git", [
      "-C",
      worktreePath,
      "remote",
      "get-url",
      "origin",
    ]);
    return stdout.trim();
  } catch (err) {
    throw shellError(err, "git", "failed to read origin remote URL");
  }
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

function extractGithubPrUrl(stdout: string): string | null {
  const match = stdout.match(/https:\/\/github\.com\/[^\s]+\/pull\/\d+/);
  return match ? match[0] : null;
}
