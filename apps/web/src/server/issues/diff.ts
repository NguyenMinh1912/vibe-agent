import "server-only";

import { stat } from "node:fs/promises";

import { GitError, type SimpleGit } from "simple-git";

import { ApiError } from "@/lib/api";
import { createGit } from "@/server/lib/git";
import { findProjectById } from "@/server/projects/project.repository";
import { issueWorktreePath } from "@/server/sessions/worktree";

import { findIssueById } from "./issue.repository";

export type DiffFileStatus =
  | "added"
  | "modified"
  | "deleted"
  | "renamed"
  | "copied"
  | "type-changed";

export type DiffFile = {
  path: string;
  oldPath: string | null;
  status: DiffFileStatus;
  additions: number;
  deletions: number;
  isBinary: boolean;
  patch: string;
};

export type IssueDiff = {
  baseRef: string | null;
  files: DiffFile[];
};

export type IssueCommit = {
  sha: string;
  shortSha: string;
  message: string;
  author: string;
  authorEmail: string;
  timestamp: string;
};

const STATUS_MAP: Record<string, DiffFileStatus> = {
  A: "added",
  M: "modified",
  D: "deleted",
  R: "renamed",
  C: "copied",
  T: "type-changed",
};

// Resolve a stable "fork point" SHA so the diff covers everything the agent
// has done in this worktree (committed + uncommitted) without dragging in
// changes that landed on the parent branch after the fork.
async function resolveBaseSha(git: SimpleGit): Promise<string | null> {
  const candidates = [
    "origin/HEAD",
    "origin/main",
    "origin/master",
    "main",
    "master",
  ];
  for (const ref of candidates) {
    try {
      await git.revparse(["--verify", "--quiet", ref]);
    } catch {
      continue;
    }
    try {
      const sha = await git.raw(["merge-base", ref, "HEAD"]);
      if (sha) return sha;
    } catch {
      // try next candidate
    }
  }
  return null;
}

type RawEntry = { status: string; oldPath: string | null; path: string };

function parseNameStatusZ(text: string): RawEntry[] {
  const out: RawEntry[] = [];
  if (!text) return out;
  const parts = text.split("\0");
  let i = 0;
  while (i < parts.length) {
    const status = parts[i];
    if (!status) {
      i += 1;
      continue;
    }
    const code = status[0];
    if (code === "R" || code === "C") {
      const oldPath = parts[i + 1];
      const newPath = parts[i + 2];
      if (oldPath && newPath) {
        out.push({ status: code, oldPath, path: newPath });
      }
      i += 3;
    } else {
      const path = parts[i + 1];
      if (path) out.push({ status: code, oldPath: null, path });
      i += 2;
    }
  }
  return out;
}

type Numstat = { additions: number; deletions: number; isBinary: boolean };

function parseNumstatZ(text: string): Map<string, Numstat> {
  const out = new Map<string, Numstat>();
  if (!text) return out;
  const parts = text.split("\0");
  let i = 0;
  while (i < parts.length) {
    const head = parts[i];
    if (!head) {
      i += 1;
      continue;
    }
    // Format: "<add>\t<del>\t<path>" OR (rename) "<add>\t<del>\t" then "<old>" "<new>"
    const tabs = head.split("\t");
    if (tabs.length < 3) {
      i += 1;
      continue;
    }
    const addStr = tabs[0];
    const delStr = tabs[1];
    const trailingPath = tabs.slice(2).join("\t");
    const isBinary = addStr === "-" && delStr === "-";
    const additions = isBinary ? 0 : Number.parseInt(addStr, 10) || 0;
    const deletions = isBinary ? 0 : Number.parseInt(delStr, 10) || 0;
    if (trailingPath === "") {
      // rename: next two parts are old, new
      const newPath = parts[i + 2];
      if (newPath) {
        out.set(newPath, { additions, deletions, isBinary });
      }
      i += 3;
    } else {
      out.set(trailingPath, { additions, deletions, isBinary });
      i += 1;
    }
  }
  return out;
}

function splitPatchByFile(patch: string): Map<string, string> {
  const out = new Map<string, string>();
  if (!patch) return out;
  const blocks = patch.split(/(?=^diff --git )/m);
  for (const block of blocks) {
    if (!block.startsWith("diff --git")) continue;
    let pathKey: string | null = null;

    const plus = block.match(/^\+\+\+ b\/(.+)$/m);
    if (plus) {
      pathKey = plus[1];
    } else {
      // pure deletion: +++ /dev/null — fall back to a/<path>
      const minus = block.match(/^--- a\/(.+)$/m);
      if (minus) {
        pathKey = minus[1];
      } else {
        const head = block.match(/^diff --git a\/(.+) b\/(.+)$/m);
        if (head) pathKey = head[2];
      }
    }
    if (pathKey) out.set(pathKey, block.replace(/\s+$/, ""));
  }
  return out;
}

function buildFileList(
  nameStatusText: string,
  numstatText: string,
  patchText: string,
): DiffFile[] {
  const entries = parseNameStatusZ(nameStatusText);
  const stats = parseNumstatZ(numstatText);
  const patches = splitPatchByFile(patchText);

  const files: DiffFile[] = entries.map((e) => {
    const s = stats.get(e.path) ?? {
      additions: 0,
      deletions: 0,
      isBinary: false,
    };
    return {
      path: e.path,
      oldPath: e.oldPath,
      status: STATUS_MAP[e.status] ?? "modified",
      additions: s.additions,
      deletions: s.deletions,
      isBinary: s.isBinary,
      patch: patches.get(e.path) ?? "",
    };
  });
  files.sort((a, b) => a.path.localeCompare(b.path));
  return files;
}

async function resolveWorktree(issueId: string): Promise<string> {
  const issue = await findIssueById(issueId);
  if (!issue) throw ApiError.notFound("Issue not found");
  const project = await findProjectById(issue.projectId);
  if (!project) throw ApiError.notFound("Project not found");
  return issueWorktreePath(project.repoPath, issue.key);
}

function gitErrorMessage(err: unknown): string {
  if (err instanceof GitError) return err.message;
  return err instanceof Error ? err.message : String(err);
}

export async function getIssueDiff(
  issueId: string,
  commits?: string[],
): Promise<IssueDiff> {
  const wt = await resolveWorktree(issueId);

  // The worktree is created lazily (first session start or "open in editor").
  // Before any session has run there's nothing to diff — return empty rather
  // than failing.
  const exists = await stat(wt)
    .then((s) => s.isDirectory())
    .catch(() => false);
  if (!exists) return { baseRef: null, files: [] };

  const git = createGit(wt);

  // When specific commits are requested, use a commit-scoped diff.
  if (commits && commits.length > 0) {
    return getIssueDiffForCommits(git, commits);
  }

  const base = await resolveBaseSha(git);
  const refArgs = base ? [base] : [];

  // Stage untracked files so they appear in the diff output.
  await git.add(".").catch(() => {});

  let nameStatus = "";
  let numstat = "";
  let patch = "";
  try {
    [nameStatus, numstat, patch] = await Promise.all([
      git.raw(["diff", "--name-status", "-z", "-M", "-C", ...refArgs]),
      git.raw(["diff", "--numstat", "-z", "-M", "-C", ...refArgs]),
      git.diff(["-M", "-C", ...refArgs]),
    ]);
  } catch (err) {
    throw ApiError.unprocessable(`git diff failed: ${gitErrorMessage(err)}`);
  }

  return { baseRef: base, files: buildFileList(nameStatus, numstat, patch) };
}

async function getIssueDiffForCommits(
  git: SimpleGit,
  shas: string[],
): Promise<IssueDiff> {
  if (shas.length === 0) return { baseRef: null, files: [] };

  const isSingle = shas.length === 1;

  // Sort topologically for the multi-commit case so we always diff oldest^..newest.
  // `--no-walk` is critical: without it, `git rev-list <shas>` walks every
  // ancestor of each input, so selecting all branch commits expands to the
  // entire repo history and `oldest` becomes the root commit (whose parent
  // doesn't exist, producing an empty diff).
  let oldest = shas[0]!;
  let newest = shas[shas.length - 1]!;
  if (!isSingle) {
    try {
      const ordered = (
        await git.raw([
          "rev-list",
          "--no-walk",
          "--topo-order",
          "--reverse",
          ...shas,
        ])
      )
        .split("\n")
        .filter(Boolean);
      if (ordered.length > 0) {
        oldest = ordered[0]!;
        newest = ordered[ordered.length - 1]!;
      }
    } catch {
      // fall back to provided order
    }
  }

  // `git show` prepends a commit header; `--format=` suppresses it so the
  // output is just the diff payload, matching `git diff`'s shape.
  const subcommand = isSingle ? "show" : "diff";
  const headerArgs = isSingle ? ["--format="] : [];
  const refArgs = isSingle ? [newest] : [`${oldest}^`, newest];
  const renameArgs = ["-M", "-C"];

  let nameStatus = "";
  let numstat = "";
  let patch = "";
  try {
    [nameStatus, numstat, patch] = await Promise.all([
      git.raw([subcommand, ...headerArgs, "--name-status", "-z", ...renameArgs, ...refArgs]),
      git.raw([subcommand, ...headerArgs, "--numstat", "-z", ...renameArgs, ...refArgs]),
      git.raw([subcommand, ...headerArgs, ...renameArgs, ...refArgs]),
    ]);
  } catch (err) {
    throw ApiError.unprocessable(`git diff failed: ${gitErrorMessage(err)}`);
  }

  return {
    baseRef: oldest,
    files: buildFileList(nameStatus, numstat, patch),
  };
}

// ---------------------------------------------------------------------------
// Commit list
// ---------------------------------------------------------------------------

export async function getIssueCommits(
  issueId: string,
): Promise<IssueCommit[]> {
  const wt = await resolveWorktree(issueId);
  const exists = await stat(wt)
    .then((s) => s.isDirectory())
    .catch(() => false);
  if (!exists) return [];

  const git = createGit(wt);
  const base = await resolveBaseSha(git);

  try {
    const log = await (base
      ? git.log({
          format: {
            hash: "%H",
            date: "%aI",
            message: "%s",
            author_name: "%an",
            author_email: "%ae",
          },
          from: base,
          to: "HEAD",
        })
      : git.log({
          format: {
            hash: "%H",
            date: "%aI",
            message: "%s",
            author_name: "%an",
            author_email: "%ae",
          },
        }));

    return log.all.map((c) => ({
      sha: c.hash,
      shortSha: c.hash.slice(0, 7),
      message: c.message,
      author: c.author_name,
      authorEmail: c.author_email,
      timestamp: c.date,
    }));
  } catch {
    return [];
  }
}
