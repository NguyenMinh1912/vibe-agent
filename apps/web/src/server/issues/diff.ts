import "server-only";

import { execFile } from "node:child_process";
import { stat } from "node:fs/promises";
import { promisify } from "node:util";

import { ApiError } from "@/lib/api";
import { findProjectById } from "@/server/projects/project.repository";
import { issueWorktreePath } from "@/server/sessions/worktree";

import { findIssueById } from "./issue.repository";

const execFileP = promisify(execFile);

const MAX_BUFFER = 64 * 1024 * 1024;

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
      await execFileP("git", [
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
      const { stdout } = await execFileP(
        "git",
        ["-C", worktreePath, "merge-base", ref, "HEAD"],
        { encoding: "utf8" },
      );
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

export async function getIssueDiff(
  issueId: string,
  commits?: string[],
): Promise<IssueDiff> {
  const issue = await findIssueById(issueId);
  if (!issue) throw ApiError.notFound("Issue not found");
  const project = await findProjectById(issue.projectId);
  if (!project) throw ApiError.notFound("Project not found");

  const wt = issueWorktreePath(project.repoPath, issue.key);

  // The worktree is created lazily (first session start or "open in editor").
  // Before any session has run there's nothing to diff — return empty rather
  // than failing.
  const exists = await stat(wt)
    .then((s) => s.isDirectory())
    .catch(() => false);
  if (!exists) return { baseRef: null, files: [] };

  // When specific commits are requested, use a commit-scoped diff.
  if (commits && commits.length > 0) {
    return getIssueDiffForCommits(wt, commits);
  }

  const base = await resolveBaseSha(wt);
  const refArgs = base ? [base] : [];

  // Stage untracked files so they appear in the diff output.
  await execFileP("git", ["-C", wt, "add", "."], {
    encoding: "utf8",
  }).catch(() => {});

  let nameStatus = "";
  let numstat = "";
  let patch = "";
  try {
    [nameStatus, numstat, patch] = await Promise.all([
      execFileP(
        "git",
        ["-C", wt, "diff", "--name-status", "-z", "-M", "-C", ...refArgs],
        { encoding: "utf8", maxBuffer: MAX_BUFFER },
      ).then((r) => r.stdout),
      execFileP(
        "git",
        ["-C", wt, "diff", "--numstat", "-z", "-M", "-C", ...refArgs],
        { encoding: "utf8", maxBuffer: MAX_BUFFER },
      ).then((r) => r.stdout),
      execFileP(
        "git",
        ["-C", wt, "diff", "-M", "-C", ...refArgs],
        { encoding: "utf8", maxBuffer: MAX_BUFFER },
      ).then((r) => r.stdout),
    ]);
  } catch (err) {
    const stderr = extractStderr(err);
    throw ApiError.unprocessable(`git diff failed: ${stderr.trim()}`);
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

// Defensive trim: some git versions emit a leading newline after `--format=`,
// which would surface as an empty first record after splitting on NUL.
function stripLeadingNul(text: string): string {
  let i = 0;
  while (i < text.length && (text[i] === "\n" || text[i] === "\r" || text[i] === "\t" || text[i] === " ")) {
    i += 1;
  }
  return i === 0 ? text : text.slice(i);
}

function extractStderr(err: unknown): string {
  if (err && typeof err === "object" && "stderr" in err) {
    const s = (err as { stderr?: unknown }).stderr;
    if (typeof s === "string") return s;
    if (s instanceof Buffer) return s.toString("utf8");
  }
  return err instanceof Error ? err.message : String(err);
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

async function getIssueDiffForCommits(
  wt: string,
  shas: string[],
): Promise<IssueDiff> {
  if (shas.length === 0) return { baseRef: null, files: [] };

  const oldest = shas.length === 1 ? shas[0]! : await (async () => {
    try {
      const { stdout } = await execFileP(
        "git",
        ["-C", wt, "rev-list", "--topo-order", "--reverse", ...shas],
        { encoding: "utf8", maxBuffer: MAX_BUFFER },
      );
      return stdout.trim().split("\n")[0] ?? shas[0]!;
    } catch {
      return shas[0]!;
    }
  })();

  const newest = shas.length === 1 ? shas[0]! : await (async () => {
    try {
      const { stdout } = await execFileP(
        "git",
        ["-C", wt, "rev-list", "--topo-order", ...shas],
        { encoding: "utf8", maxBuffer: MAX_BUFFER },
      );
      return stdout.trim().split("\n")[0] ?? shas[shas.length - 1]!;
    } catch {
      return shas[shas.length - 1]!;
    }
  })();

  const isSingle = shas.length === 1;
  const diffRange = isSingle ? [newest] : [`${oldest}^`, newest];
  const gitShowOrDiff = isSingle ? "show" : "diff";
  // `git show` prepends a commit header; suppress it so the output is just
  // the diff payload, matching `git diff`'s shape for the multi-commit path.
  const suppressHeader = isSingle ? ["--format="] : [];

  let nameStatus = "";
  let numstat = "";
  let patch = "";

  try {
    [nameStatus, numstat, patch] = await Promise.all([
      execFileP(
        "git",
        ["-C", wt, gitShowOrDiff, ...suppressHeader, "--name-status", "-z", "-M", "-C", ...diffRange],
        { encoding: "utf8", maxBuffer: MAX_BUFFER },
      ).then((r) => stripLeadingNul(r.stdout)),
      execFileP(
        "git",
        ["-C", wt, gitShowOrDiff, ...suppressHeader, "--numstat", "-z", "-M", "-C", ...diffRange],
        { encoding: "utf8", maxBuffer: MAX_BUFFER },
      ).then((r) => stripLeadingNul(r.stdout)),
      execFileP(
        "git",
        ["-C", wt, gitShowOrDiff, ...suppressHeader, "-M", "-C", ...diffRange],
        { encoding: "utf8", maxBuffer: MAX_BUFFER },
      ).then((r) => r.stdout),
    ]);
  } catch (err) {
    throw ApiError.unprocessable(`git diff failed: ${extractStderr(err)}`);
  }

  const files = buildFileList(nameStatus, numstat, patch);
  return { baseRef: oldest, files };
}

// ---------------------------------------------------------------------------
// Commit list
// ---------------------------------------------------------------------------

export async function getIssueCommits(
  issueId: string,
): Promise<IssueCommit[]> {
  const issue = await findIssueById(issueId);
  if (!issue) throw ApiError.notFound("Issue not found");
  const project = await findProjectById(issue.projectId);
  if (!project) throw ApiError.notFound("Project not found");

  const wt = issueWorktreePath(project.repoPath, issue.key);
  const exists = await stat(wt)
    .then((s) => s.isDirectory())
    .catch(() => false);
  if (!exists) return [];

  const base = await resolveBaseSha(wt);
  const rangeArg = base ? `${base}..HEAD` : "HEAD";

  let raw = "";
  try {
    ({ stdout: raw } = await execFileP(
      "git",
      ["-C", wt, "log", "--pretty=format:%H|%s|%an|%ae|%aI", rangeArg, "--"],
      { encoding: "utf8", maxBuffer: MAX_BUFFER },
    ));
  } catch {
    return [];
  }

  return raw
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
}
