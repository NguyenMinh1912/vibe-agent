import { stat } from "node:fs/promises";

import { GitError } from "simple-git";

import type {
  Commit,
  DiffFile,
  DiffFileStatus,
  GetCommitsRequest,
  GetCommitsResponse,
  GetDiffRequest,
  GetDiffResponse,
} from "@vibe/host-protocol";

import { HostError } from "./lib/error";
import { createGit } from "./lib/git";

const STATUS_MAP: Record<string, DiffFileStatus> = {
  A: "added",
  M: "modified",
  D: "deleted",
  R: "renamed",
  C: "copied",
  T: "type-changed",
};

// Resolve a stable fork-point SHA so the diff covers everything done in
// the worktree (committed + uncommitted) without dragging in changes that
// landed on the parent branch after the fork.
async function resolveBaseSha(worktreePath: string): Promise<string | null> {
  const git = createGit(worktreePath);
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

// ---------------------------------------------------------------------------
// Commit list
// ---------------------------------------------------------------------------

export async function getCommits(
  input: GetCommitsRequest,
): Promise<GetCommitsResponse> {
  const { worktreePath } = input;

  const exists = await stat(worktreePath)
    .then((s) => s.isDirectory())
    .catch(() => false);
  if (!exists) return { commits: [] };

  const base = await resolveBaseSha(worktreePath);
  const git = createGit(worktreePath);

  try {
    const log = await (base
      ? git.log({
          format: { hash: "%H", date: "%aI", message: "%s", author_name: "%an", author_email: "%ae" },
          from: base,
          to: "HEAD",
        })
      : git.log({
          format: { hash: "%H", date: "%aI", message: "%s", author_name: "%an", author_email: "%ae" },
        }));

    const commits: Commit[] = log.all.map((c) => ({
      sha: c.hash,
      shortSha: c.hash.slice(0, 7),
      message: c.message,
      author: c.author_name,
      authorEmail: c.author_email,
      timestamp: c.date,
    }));
    return { commits };
  } catch {
    return { commits: [] };
  }
}

// ---------------------------------------------------------------------------
// Commit-scoped diff helpers
// ---------------------------------------------------------------------------

/**
 * Get the diff for one commit: `git show <sha>`.
 *
 * `--format=` suppresses the commit header so the output is just the diff
 * payload — without it, slicing the header off `--name-status -z` output
 * drops the leading status character and shifts every remaining status
 * into a path slot (paths become "A"/"M", with duplicate React keys
 * downstream).
 */
async function getDiffForSingleCommit(
  worktreePath: string,
  sha: string,
): Promise<{ nameStatus: string; numstat: string; patch: string }> {
  const git = createGit(worktreePath);
  const [nameStatus, numstat, patch] = await Promise.all([
    git.raw(["show", "--format=", "--name-status", "-z", "-M", "-C", sha]),
    git.raw(["show", "--format=", "--numstat", "-z", "-M", "-C", sha]),
    git.raw(["show", "--format=", "-M", "-C", sha]),
  ]);
  return { nameStatus, numstat, patch };
}

/**
 * Build a combined diff across an ordered set of commit SHAs.
 *
 * Strategy:
 *   • Single commit  → `git show <sha>`
 *   • Multiple       → `git diff <oldest>^ <newest>` (sorted topologically)
 */
async function getDiffForCommits(
  worktreePath: string,
  shas: string[],
): Promise<GetDiffResponse> {
  if (shas.length === 0) return { baseRef: null, files: [] };

  if (shas.length === 1) {
    const sha = shas[0]!;
    try {
      const { nameStatus, numstat, patch } = await getDiffForSingleCommit(
        worktreePath,
        sha,
      );
      const files = buildFileList(nameStatus, numstat, patch);
      return { baseRef: sha, files };
    } catch {
      return { baseRef: null, files: [] };
    }
  }

  // For multiple commits: sort topologically, then diff oldest^..newest.
  // `--no-walk` is critical: without it, `git rev-list <shas>` walks every
  // ancestor of each input, so selecting all branch commits expands to the
  // entire repo history and `oldest` becomes the root commit (whose parent
  // doesn't exist, producing an empty diff).
  const git = createGit(worktreePath);
  let orderedShas: string[];
  try {
    const out = await git.raw([
      "rev-list",
      "--no-walk",
      "--topo-order",
      "--reverse",
      ...shas,
    ]);
    orderedShas = out.split("\n").filter(Boolean);
  } catch {
    orderedShas = shas;
  }

  const oldest = orderedShas[0]!;
  const newest = orderedShas[orderedShas.length - 1]!;

  let nameStatus = "";
  let numstat = "";
  let patch = "";
  try {
    [nameStatus, numstat, patch] = await Promise.all([
      git
        .raw([
          "diff",
          "--name-status",
          "-z",
          "-M",
          "-C",
          `${oldest}^`,
          newest,
        ])
        .catch(() => ""),
      git
        .raw([
          "diff",
          "--numstat",
          "-z",
          "-M",
          "-C",
          `${oldest}^`,
          newest,
        ])
        .catch(() => ""),
      git.diff(["-M", "-C", `${oldest}^`, newest]).catch(() => ""),
    ]);
  } catch (err) {
    throw HostError.unprocessable(
      `git diff failed: ${err instanceof GitError ? err.message : String(err)}`,
    );
  }

  const files = buildFileList(nameStatus, numstat, patch);
  return { baseRef: oldest, files };
}

function buildFileList(
  nameStatus: string,
  numstat: string,
  patch: string,
): DiffFile[] {
  const entries = parseNameStatusZ(nameStatus);
  const stats = parseNumstatZ(numstat);
  const patches = splitPatchByFile(patch);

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

// ---------------------------------------------------------------------------
// Diff (full branch or scoped to selected commits)
// ---------------------------------------------------------------------------

export async function getDiff(input: GetDiffRequest): Promise<GetDiffResponse> {
  const { worktreePath, commits } = input;

  // The worktree is created lazily (first session start or "open in
  // editor"). Before any session has run there's nothing to diff —
  // return empty rather than failing.
  const exists = await stat(worktreePath)
    .then((s) => s.isDirectory())
    .catch(() => false);
  if (!exists) return { baseRef: null, files: [] };

  // When specific commits are requested, delegate to the commit-scoped path.
  if (commits && commits.length > 0) {
    return getDiffForCommits(worktreePath, commits);
  }

  const base = await resolveBaseSha(worktreePath);
  const refArgs = base ? [base] : [];
  const git = createGit(worktreePath);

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
    throw HostError.unprocessable(
      `git diff failed: ${err instanceof GitError ? err.message : String(err)}`,
    );
  }

  const files = buildFileList(nameStatus, numstat, patch);
  return { baseRef: base, files };
}
