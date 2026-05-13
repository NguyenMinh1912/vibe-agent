import { stat } from "node:fs/promises";

import type {
  DiffFile,
  DiffFileStatus,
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

export async function getDiff(input: GetDiffRequest): Promise<GetDiffResponse> {
  const { worktreePath } = input;

  // The worktree is created lazily (first session start or "open in
  // editor"). Before any session has run there's nothing to diff —
  // return empty rather than failing.
  const exists = await stat(worktreePath)
    .then((s) => s.isDirectory())
    .catch(() => false);
  if (!exists) return { baseRef: null, files: [] };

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

  const entries = parseNameStatusZ(nameStatus);
  const stats = parseNumstatZ(numstat);
  const patches = splitPatchByFile(patch);

  const files: DiffFile[] = entries.map((e) => {
    const stat = stats.get(e.path) ?? {
      additions: 0,
      deletions: 0,
      isBinary: false,
    };
    return {
      path: e.path,
      oldPath: e.oldPath,
      status: STATUS_MAP[e.status] ?? "modified",
      additions: stat.additions,
      deletions: stat.deletions,
      isBinary: stat.isBinary,
      patch: patches.get(e.path) ?? "",
    };
  });

  files.sort((a, b) => a.path.localeCompare(b.path));

  return { baseRef: base, files };
}
