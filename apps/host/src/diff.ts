import { stat } from "node:fs/promises";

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
import { HUGE_MAX_BUFFER, extractStderrTrimmed, runCommand } from "./lib/shell";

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
  const candidates = [
    "origin/HEAD",
    "origin/main",
    "origin/master",
    "main",
    "master",
  ];
  for (const ref of candidates) {
    try {
      await runCommand("git", [
        "-C",
        worktreePath,
        "rev-parse",
        "--verify",
        "--quiet",
        ref,
      ]);
    } catch {
      continue;
    }
    try {
      const { stdout } = await runCommand("git", [
        "-C",
        worktreePath,
        "merge-base",
        ref,
        "HEAD",
      ]);
      const sha = stdout.trim();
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
  const rangeArg = base ? `${base}..HEAD` : "HEAD";

  let raw = "";
  try {
    ({ stdout: raw } = await runCommand(
      "git",
      [
        "-C",
        worktreePath,
        "log",
        "--pretty=format:%H|%s|%an|%ae|%aI",
        rangeArg,
        "--",
      ],
      { maxBuffer: HUGE_MAX_BUFFER },
    ));
  } catch {
    return { commits: [] };
  }

  const commits: Commit[] = raw
    .split("\n")
    .filter(Boolean)
    .map((line) => {
      const [sha = "", message = "", author = "", authorEmail = "", timestamp = ""] =
        line.split("|");
      return {
        sha,
        shortSha: sha.slice(0, 7),
        message,
        author,
        authorEmail,
        timestamp,
      };
    });

  return { commits };
}

// ---------------------------------------------------------------------------
// Commit-scoped diff helpers
// ---------------------------------------------------------------------------

/**
 * Get the diff for one commit: `git show <sha> --unified=3`.
 */
async function getDiffForSingleCommit(
  worktreePath: string,
  sha: string,
): Promise<{ nameStatus: string; numstat: string; patch: string }> {
  const [nameStatus, numstat, patch] = await Promise.all([
    runCommand(
      "git",
      ["-C", worktreePath, "show", "--name-status", "-z", "-M", "-C", sha],
      { maxBuffer: HUGE_MAX_BUFFER },
    ).then((r) => {
      // `git show --name-status` prepends a commit header; strip everything
      // before the first NUL-separated name-status block.
      const nul = r.stdout.indexOf("\0");
      return nul >= 0 ? r.stdout.slice(nul) : r.stdout;
    }),
    runCommand(
      "git",
      ["-C", worktreePath, "show", "--numstat", "-z", "-M", "-C", sha],
      { maxBuffer: HUGE_MAX_BUFFER },
    ).then((r) => {
      const nul = r.stdout.indexOf("\0");
      return nul >= 0 ? r.stdout.slice(nul) : r.stdout;
    }),
    runCommand(
      "git",
      ["-C", worktreePath, "show", "-M", "-C", sha],
      { maxBuffer: HUGE_MAX_BUFFER },
    ).then((r) => r.stdout),
  ]);
  return { nameStatus, numstat, patch };
}

/**
 * Build a combined diff across an ordered set of commit SHAs.
 *
 * Strategy:
 *   • Contiguous range  → `git diff <oldest>^ <newest>` (single fast call)
 *   • Non-contiguous    → per-commit `git show`, merge file lists
 *
 * "Contiguous" means every adjacent pair (sorted by commit order in the
 * repo) is parent→child.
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

  // For multiple commits: use git diff between oldest parent and newest.
  // Sort commits by topological order first.
  let orderedShas: string[];
  try {
    const { stdout } = await runCommand(
      "git",
      ["-C", worktreePath, "rev-list", "--topo-order", "--reverse", ...shas],
      { maxBuffer: HUGE_MAX_BUFFER },
    );
    orderedShas = stdout.trim().split("\n").filter(Boolean);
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
      runCommand(
        "git",
        [
          "-C", worktreePath, "diff",
          "--name-status", "-z", "-M", "-C",
          `${oldest}^`, newest,
        ],
        { maxBuffer: HUGE_MAX_BUFFER },
      ).then((r) => r.stdout).catch(() => ""),
      runCommand(
        "git",
        [
          "-C", worktreePath, "diff",
          "--numstat", "-z", "-M", "-C",
          `${oldest}^`, newest,
        ],
        { maxBuffer: HUGE_MAX_BUFFER },
      ).then((r) => r.stdout).catch(() => ""),
      runCommand(
        "git",
        ["-C", worktreePath, "diff", "-M", "-C", `${oldest}^`, newest],
        { maxBuffer: HUGE_MAX_BUFFER },
      ).then((r) => r.stdout).catch(() => ""),
    ]);
  } catch (err) {
    throw HostError.unprocessable(
      `git diff failed: ${extractStderrTrimmed(err)}`,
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

  // Stage untracked files so they appear in the diff output.
  await runCommand("git", ["-C", worktreePath, "add", "."]).catch(() => {});

  let nameStatus = "";
  let numstat = "";
  let patch = "";
  try {
    [nameStatus, numstat, patch] = await Promise.all([
      runCommand(
        "git",
        [
          "-C",
          worktreePath,
          "diff",
          "--name-status",
          "-z",
          "-M",
          "-C",
          ...refArgs,
        ],
        { maxBuffer: HUGE_MAX_BUFFER },
      ).then((r) => r.stdout),
      runCommand(
        "git",
        [
          "-C",
          worktreePath,
          "diff",
          "--numstat",
          "-z",
          "-M",
          "-C",
          ...refArgs,
        ],
        { maxBuffer: HUGE_MAX_BUFFER },
      ).then((r) => r.stdout),
      runCommand(
        "git",
        ["-C", worktreePath, "diff", "-M", "-C", ...refArgs],
        { maxBuffer: HUGE_MAX_BUFFER },
      ).then((r) => r.stdout),
    ]);
  } catch (err) {
    throw HostError.unprocessable(`git diff failed: ${extractStderrTrimmed(err)}`);
  }

  const files = buildFileList(nameStatus, numstat, patch);
  return { baseRef: base, files };
}
