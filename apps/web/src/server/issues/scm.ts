import "server-only";

import { execFile } from "node:child_process";
import { stat, unlink } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";

import { ApiError } from "@/lib/api";
import { findProjectById } from "@/server/projects/project.repository";
import { issueWorktreePath } from "@/server/sessions/worktree";

import { findIssueById } from "./issue.repository";

const execFileP = promisify(execFile);

const MAX_BUFFER = 64 * 1024 * 1024;

export type ScmChangeStatus =
  | "added"
  | "modified"
  | "deleted"
  | "renamed"
  | "copied"
  | "type-changed"
  | "untracked"
  | "conflicted";

export type ScmChange = {
  /** Path relative to worktree root, forward-slashed. */
  path: string;
  /** Original path for renames/copies. */
  oldPath: string | null;
  status: ScmChangeStatus;
};

export type ScmStatus = {
  branch: string | null;
  ahead: number;
  behind: number;
  staged: ScmChange[];
  unstaged: ScmChange[];
  untracked: ScmChange[];
};

export type ScmFileDiff = {
  path: string;
  oldPath: string | null;
  status: ScmChangeStatus;
  patch: string;
  isBinary: boolean;
  /** Whether the patch is for the staged ("index") or unstaged ("worktree") view. */
  source: "staged" | "unstaged";
};

export type CommitResult = {
  sha: string;
  branch: string | null;
};

const PORCELAIN_TO_STATUS: Record<string, ScmChangeStatus> = {
  M: "modified",
  A: "added",
  D: "deleted",
  R: "renamed",
  C: "copied",
  T: "type-changed",
  U: "conflicted",
  "?": "untracked",
};

function mapPorcelainCode(code: string): ScmChangeStatus {
  return PORCELAIN_TO_STATUS[code] ?? "modified";
}

function extractStderr(err: unknown): string {
  if (err && typeof err === "object" && "stderr" in err) {
    const s = (err as { stderr?: unknown }).stderr;
    if (typeof s === "string") return s;
    if (s instanceof Buffer) return s.toString("utf8");
  }
  return err instanceof Error ? err.message : String(err);
}

async function resolveWorktreePath(issueId: string): Promise<string> {
  const issue = await findIssueById(issueId);
  if (!issue) throw ApiError.notFound("Issue not found");
  const project = await findProjectById(issue.projectId);
  if (!project) throw ApiError.notFound("Project not found");
  return issueWorktreePath(project.repoPath, issue.key);
}

async function worktreeExists(worktreePath: string): Promise<boolean> {
  return stat(worktreePath)
    .then((s) => s.isDirectory())
    .catch(() => false);
}

function emptyStatus(): ScmStatus {
  return {
    branch: null,
    ahead: 0,
    behind: 0,
    staged: [],
    unstaged: [],
    untracked: [],
  };
}

// Resolve current branch + ahead/behind from `git status --porcelain=v2 --branch`
// header lines. Header format reference:
//   # branch.oid <sha> | (initial)
//   # branch.head <name> | (detached)
//   # branch.upstream <upstream>
//   # branch.ab +<ahead> -<behind>
function parseBranchHeader(line: string): {
  branch?: string | null;
  ahead?: number;
  behind?: number;
} {
  if (line.startsWith("# branch.head ")) {
    const name = line.slice("# branch.head ".length).trim();
    return { branch: name === "(detached)" ? null : name };
  }
  if (line.startsWith("# branch.ab ")) {
    const m = line.match(/\+([0-9]+) -([0-9]+)/);
    if (m) {
      return {
        ahead: Number.parseInt(m[1], 10),
        behind: Number.parseInt(m[2], 10),
      };
    }
  }
  return {};
}

// Parse `git status --porcelain=v2 -z --branch` output. The `-z` flag uses
// NUL terminators and inhibits path quoting; rename entries are followed by
// a NUL-separated <oldPath> field.
function parseStatusZ(text: string): {
  branch: string | null;
  ahead: number;
  behind: number;
  staged: ScmChange[];
  unstaged: ScmChange[];
  untracked: ScmChange[];
} {
  const out = {
    branch: null as string | null,
    ahead: 0,
    behind: 0,
    staged: [] as ScmChange[],
    unstaged: [] as ScmChange[],
    untracked: [] as ScmChange[],
  };
  if (!text) return out;
  const parts = text.split("\0");
  let i = 0;
  while (i < parts.length) {
    const entry = parts[i];
    if (!entry) {
      i += 1;
      continue;
    }
    if (entry.startsWith("#")) {
      const header = parseBranchHeader(entry);
      if (header.branch !== undefined) out.branch = header.branch;
      if (header.ahead !== undefined) out.ahead = header.ahead;
      if (header.behind !== undefined) out.behind = header.behind;
      i += 1;
      continue;
    }
    const kind = entry[0];
    if (kind === "?") {
      // "? <path>"
      const path = entry.slice(2);
      if (path) out.untracked.push({ path, oldPath: null, status: "untracked" });
      i += 1;
      continue;
    }
    if (kind === "1") {
      // "1 XY <subs> <mH> <mI> <mW> <hH> <hI> <path>"
      const space = entry.indexOf(" ", 2);
      const xy = entry.slice(2, space);
      const path = entry.slice(entry.lastIndexOf(" ") + 1);
      const X = xy[0];
      const Y = xy[1];
      if (X && X !== ".") {
        out.staged.push({
          path,
          oldPath: null,
          status: mapPorcelainCode(X),
        });
      }
      if (Y && Y !== ".") {
        out.unstaged.push({
          path,
          oldPath: null,
          status: mapPorcelainCode(Y),
        });
      }
      i += 1;
      continue;
    }
    if (kind === "2") {
      // "2 XY <subs> <mH> <mI> <mW> <hH> <hI> <X><score> <path>\0<oldPath>"
      const space = entry.indexOf(" ", 2);
      const xy = entry.slice(2, space);
      // Path is the last whitespace-separated field; oldPath follows in next NUL chunk.
      const newPath = entry.slice(entry.lastIndexOf(" ") + 1);
      const oldPath = parts[i + 1] ?? null;
      const X = xy[0];
      const Y = xy[1];
      if (X && X !== ".") {
        out.staged.push({
          path: newPath,
          oldPath,
          status: mapPorcelainCode(X),
        });
      }
      if (Y && Y !== ".") {
        out.unstaged.push({
          path: newPath,
          oldPath,
          status: mapPorcelainCode(Y),
        });
      }
      i += 2;
      continue;
    }
    if (kind === "u") {
      // Unmerged: "u XY <...> <path>"
      const path = entry.slice(entry.lastIndexOf(" ") + 1);
      out.unstaged.push({ path, oldPath: null, status: "conflicted" });
      i += 1;
      continue;
    }
    i += 1;
  }
  return out;
}

export async function getScmStatus(issueId: string): Promise<ScmStatus> {
  const wt = await resolveWorktreePath(issueId);
  if (!(await worktreeExists(wt))) return emptyStatus();
  let stdout = "";
  try {
    const result = await execFileP(
      "git",
      ["-C", wt, "status", "--porcelain=v2", "--branch", "-z"],
      { encoding: "utf8", maxBuffer: MAX_BUFFER },
    );
    stdout = result.stdout;
  } catch (err) {
    throw ApiError.unprocessable(
      `git status failed: ${extractStderr(err).trim()}`,
    );
  }
  return parseStatusZ(stdout);
}

function assertRelativePaths(paths: string[]): void {
  for (const p of paths) {
    if (!p || p.startsWith("/") || p.includes("..") || p.startsWith("-")) {
      throw ApiError.badRequest(`Invalid path: ${p}`);
    }
  }
}

export async function stageFiles(
  issueId: string,
  paths: string[],
): Promise<void> {
  assertRelativePaths(paths);
  if (paths.length === 0) return;
  const wt = await resolveWorktreePath(issueId);
  if (!(await worktreeExists(wt))) {
    throw ApiError.unprocessable("Worktree does not exist yet");
  }
  try {
    // `git add -A` covers untracked + tracked + deleted.
    await execFileP("git", ["-C", wt, "add", "-A", "--", ...paths], {
      encoding: "utf8",
      maxBuffer: MAX_BUFFER,
    });
  } catch (err) {
    throw ApiError.unprocessable(
      `git add failed: ${extractStderr(err).trim()}`,
    );
  }
}

export async function unstageFiles(
  issueId: string,
  paths: string[],
): Promise<void> {
  assertRelativePaths(paths);
  if (paths.length === 0) return;
  const wt = await resolveWorktreePath(issueId);
  if (!(await worktreeExists(wt))) return;
  try {
    // Works on both initial commit (no HEAD) and normal repos.
    await execFileP("git", ["-C", wt, "reset", "-q", "HEAD", "--", ...paths], {
      encoding: "utf8",
      maxBuffer: MAX_BUFFER,
    }).catch(async (err) => {
      const stderr = extractStderr(err);
      if (stderr.includes("ambiguous argument 'HEAD'")) {
        // No HEAD yet (empty repo) — use rm --cached to unstage.
        await execFileP(
          "git",
          ["-C", wt, "rm", "--cached", "-r", "--", ...paths],
          { encoding: "utf8", maxBuffer: MAX_BUFFER },
        );
        return;
      }
      throw err;
    });
  } catch (err) {
    throw ApiError.unprocessable(
      `git reset failed: ${extractStderr(err).trim()}`,
    );
  }
}

// "Discard changes" — VSCode-style. For tracked files this restores them
// from HEAD; for untracked files it deletes them from the worktree.
export async function discardChanges(
  issueId: string,
  paths: string[],
): Promise<void> {
  assertRelativePaths(paths);
  if (paths.length === 0) return;
  const wt = await resolveWorktreePath(issueId);
  if (!(await worktreeExists(wt))) return;

  // Best-effort restore for tracked files. Use `git restore` with both
  // worktree and staged so the file matches HEAD across index + worktree.
  try {
    await execFileP(
      "git",
      [
        "-C",
        wt,
        "restore",
        "--worktree",
        "--staged",
        "--source=HEAD",
        "--",
        ...paths,
      ],
      { encoding: "utf8", maxBuffer: MAX_BUFFER },
    );
  } catch {
    // ignore — paths may be untracked, handled below
  }

  // For paths still present (untracked files), unlink them from disk.
  // We resolve each path safely under the worktree root.
  const root = path.resolve(wt);
  for (const rel of paths) {
    const target = path.resolve(root, rel);
    if (target !== root && !target.startsWith(root + path.sep)) continue;
    try {
      const s = await stat(target);
      if (s.isFile()) {
        // Only unlink if it's still untracked; check via ls-files.
        const { stdout } = await execFileP(
          "git",
          ["-C", wt, "ls-files", "--", rel],
          { encoding: "utf8" },
        );
        if (!stdout.trim()) {
          await unlink(target).catch(() => undefined);
        }
      }
    } catch {
      // path no longer exists — fine
    }
  }
}

export async function commitStaged(
  issueId: string,
  message: string,
): Promise<CommitResult> {
  if (!message.trim()) {
    throw ApiError.badRequest("Commit message is required");
  }
  const wt = await resolveWorktreePath(issueId);
  if (!(await worktreeExists(wt))) {
    throw ApiError.unprocessable("Worktree does not exist yet");
  }
  try {
    await execFileP(
      "git",
      ["-C", wt, "commit", "-m", message],
      { encoding: "utf8", maxBuffer: MAX_BUFFER },
    );
  } catch (err) {
    const stderr = extractStderr(err);
    if (
      stderr.includes("nothing to commit") ||
      stderr.includes("no changes added to commit")
    ) {
      throw ApiError.unprocessable("Nothing to commit");
    }
    if (
      stderr.includes("Please tell me who you are") ||
      stderr.includes("user.email") ||
      stderr.includes("user.name")
    ) {
      throw ApiError.unprocessable(
        "Git identity not configured on the server. Set user.name and user.email in git config.",
      );
    }
    throw ApiError.unprocessable(`git commit failed: ${stderr.trim()}`);
  }

  // Resolve the new commit SHA + current branch for the response.
  let sha = "";
  let branch: string | null = null;
  try {
    const { stdout } = await execFileP(
      "git",
      ["-C", wt, "rev-parse", "HEAD"],
      { encoding: "utf8" },
    );
    sha = stdout.trim();
  } catch {
    // ignore — commit succeeded even if rev-parse fails
  }
  try {
    const { stdout } = await execFileP(
      "git",
      ["-C", wt, "rev-parse", "--abbrev-ref", "HEAD"],
      { encoding: "utf8" },
    );
    const name = stdout.trim();
    branch = name === "HEAD" ? null : name;
  } catch {
    // ignore
  }
  return { sha, branch };
}

function statusFromGitDiffName(code: string): ScmChangeStatus {
  switch (code) {
    case "A":
      return "added";
    case "D":
      return "deleted";
    case "R":
      return "renamed";
    case "C":
      return "copied";
    case "T":
      return "type-changed";
    case "M":
    default:
      return "modified";
  }
}

// Diff for a single file. `source` selects whether to show staged (cached)
// or worktree (unstaged) changes. Untracked files don't have a tracked
// counterpart — we synthesize a "new file" patch by reading the file.
export async function getScmFileDiff(
  issueId: string,
  filePath: string,
  source: "staged" | "unstaged",
): Promise<ScmFileDiff> {
  if (!filePath) throw ApiError.badRequest("path is required");
  assertRelativePaths([filePath]);
  const wt = await resolveWorktreePath(issueId);
  if (!(await worktreeExists(wt))) {
    throw ApiError.notFound("Worktree does not exist");
  }

  // For unstaged: also handle untracked. Probe ls-files first.
  if (source === "unstaged") {
    const tracked = await execFileP(
      "git",
      ["-C", wt, "ls-files", "--", filePath],
      { encoding: "utf8" },
    )
      .then((r) => !!r.stdout.trim())
      .catch(() => false);

    if (!tracked) {
      // Untracked — synthesize a "new file" diff by reading content.
      const target = path.resolve(wt, filePath);
      try {
        const s = await stat(target);
        if (!s.isFile()) {
          throw ApiError.badRequest(`Path is not a file: ${filePath}`);
        }
        const { readFile } = await import("node:fs/promises");
        const buffer = await readFile(target);
        const isBinary = looksBinary(buffer);
        if (isBinary) {
          return {
            path: filePath,
            oldPath: null,
            status: "untracked",
            patch: "",
            isBinary: true,
            source,
          };
        }
        const content = buffer.toString("utf8");
        return {
          path: filePath,
          oldPath: null,
          status: "untracked",
          patch: synthesizeNewFilePatch(filePath, content),
          isBinary: false,
          source,
        };
      } catch (err) {
        if (err instanceof ApiError) throw err;
        throw ApiError.notFound(`File does not exist: ${filePath}`);
      }
    }
  }

  const args = source === "staged"
    ? ["-C", wt, "diff", "--cached", "-M", "-C", "--", filePath]
    : ["-C", wt, "diff", "-M", "-C", "--", filePath];

  let patch = "";
  try {
    const { stdout } = await execFileP("git", args, {
      encoding: "utf8",
      maxBuffer: MAX_BUFFER,
    });
    patch = stdout;
  } catch (err) {
    throw ApiError.unprocessable(
      `git diff failed: ${extractStderr(err).trim()}`,
    );
  }

  // Resolve status for this single file via --name-status.
  let status: ScmChangeStatus = "modified";
  let oldPath: string | null = null;
  try {
    const nameArgs = source === "staged"
      ? ["-C", wt, "diff", "--cached", "--name-status", "-z", "-M", "-C", "--", filePath]
      : ["-C", wt, "diff", "--name-status", "-z", "-M", "-C", "--", filePath];
    const { stdout } = await execFileP("git", nameArgs, { encoding: "utf8" });
    const fields = stdout.split("\0").filter(Boolean);
    if (fields.length > 0) {
      const code = fields[0][0];
      status = statusFromGitDiffName(code);
      if (code === "R" || code === "C") {
        oldPath = fields[1] ?? null;
      }
    }
  } catch {
    // ignore — fallback values are fine
  }

  const isBinary = /^Binary files .* and .* differ$/m.test(patch);
  return {
    path: filePath,
    oldPath,
    status,
    patch,
    isBinary,
    source,
  };
}

function looksBinary(buffer: Buffer): boolean {
  const sample = buffer.subarray(0, Math.min(buffer.length, 8000));
  for (let i = 0; i < sample.length; i++) {
    if (sample[i] === 0) return true;
  }
  return false;
}

// Build a synthetic unified-diff for an untracked file so the existing
// patch viewer can render it as a new-file addition.
function synthesizeNewFilePatch(relPath: string, content: string): string {
  const lines = content.length === 0 ? [] : content.split("\n");
  // Drop trailing empty entry produced by content ending with "\n".
  if (lines.length > 0 && lines[lines.length - 1] === "" && content.endsWith("\n")) {
    lines.pop();
  }
  const newLines = lines.length;
  const header =
    `diff --git a/${relPath} b/${relPath}\n` +
    `new file mode 100644\n` +
    `--- /dev/null\n` +
    `+++ b/${relPath}\n` +
    (newLines === 0 ? "" : `@@ -0,0 +1,${newLines} @@\n`);
  const body = lines.map((l) => `+${l}`).join("\n");
  return header + body;
}
