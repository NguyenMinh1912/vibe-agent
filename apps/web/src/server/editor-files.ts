import "server-only";

import { mkdir, readFile, readdir, stat, writeFile } from "node:fs/promises";
import path from "node:path";

import { ApiError } from "@/lib/api";
import type {
  WorktreeEntryDTO,
  WorktreeFileContentDTO,
  WorktreeTreeDTO,
} from "@/lib/validations/editor-schema";

const MAX_TEXT_FILE_BYTES = 2 * 1024 * 1024;

const HIDDEN_DIRS = new Set([".git", "node_modules", ".next"]);

function resolveSafe(worktreePath: string, relPath: string): string {
  const root = path.resolve(worktreePath);
  const normalizedRel = relPath.replace(/^[/\\]+/, "");
  const target = path.resolve(root, normalizedRel);
  const rootWithSep = root.endsWith(path.sep) ? root : root + path.sep;
  if (target !== root && !target.startsWith(rootWithSep)) {
    throw ApiError.badRequest("Path escapes worktree root");
  }
  return target;
}

function toRel(worktreePath: string, abs: string): string {
  const rel = path.relative(worktreePath, abs);
  return rel.split(path.sep).join("/");
}

export async function listWorktreeTree({
  worktreePath,
  relPath,
}: {
  worktreePath: string;
  relPath: string;
}): Promise<WorktreeTreeDTO> {
  const target = resolveSafe(worktreePath, relPath);

  let stats;
  try {
    stats = await stat(target);
  } catch {
    throw ApiError.notFound(`Path does not exist: ${relPath || "/"}`);
  }
  if (!stats.isDirectory()) {
    throw ApiError.badRequest(`Path is not a directory: ${relPath || "/"}`);
  }

  let dirents;
  try {
    dirents = await readdir(target, { withFileTypes: true });
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    if (code === "EACCES" || code === "EPERM") {
      throw ApiError.forbidden(`Permission denied: ${relPath || "/"}`);
    }
    throw ApiError.internal("Failed to read directory");
  }

  const entries: WorktreeEntryDTO[] = dirents
    .filter((d) => !HIDDEN_DIRS.has(d.name))
    .map((d) => ({
      name: d.name,
      path: toRel(worktreePath, path.join(target, d.name)),
      kind: d.isDirectory() ? ("directory" as const) : ("file" as const),
    }));

  entries.sort((a, b) => {
    if (a.kind !== b.kind) return a.kind === "directory" ? -1 : 1;
    return a.name.localeCompare(b.name);
  });

  return {
    path: toRel(worktreePath, target),
    entries,
  };
}

function looksBinary(buffer: Buffer): boolean {
  const sample = buffer.subarray(0, Math.min(buffer.length, 8000));
  for (let i = 0; i < sample.length; i++) {
    if (sample[i] === 0) return true;
  }
  return false;
}

export async function readWorktreeFile({
  worktreePath,
  relPath,
}: {
  worktreePath: string;
  relPath: string;
}): Promise<WorktreeFileContentDTO> {
  const target = resolveSafe(worktreePath, relPath);

  let stats;
  try {
    stats = await stat(target);
  } catch {
    throw ApiError.notFound(`File does not exist: ${relPath}`);
  }
  if (!stats.isFile()) {
    throw ApiError.badRequest(`Path is not a file: ${relPath}`);
  }
  if (stats.size > MAX_TEXT_FILE_BYTES) {
    return {
      path: toRel(worktreePath, target),
      content: "",
      isBinary: true,
      size: stats.size,
    };
  }

  const buffer = await readFile(target);
  const isBinary = looksBinary(buffer);
  return {
    path: toRel(worktreePath, target),
    content: isBinary ? "" : buffer.toString("utf8"),
    isBinary,
    size: stats.size,
  };
}

export async function writeWorktreeFile({
  worktreePath,
  relPath,
  content,
}: {
  worktreePath: string;
  relPath: string;
  content: string;
}): Promise<WorktreeFileContentDTO> {
  const target = resolveSafe(worktreePath, relPath);

  try {
    const existing = await stat(target);
    if (existing.isDirectory()) {
      throw ApiError.badRequest(`Path is a directory: ${relPath}`);
    }
  } catch (err) {
    if (err instanceof ApiError) throw err;
    // File does not exist — create parent directory if needed.
    await mkdir(path.dirname(target), { recursive: true });
  }

  await writeFile(target, content, "utf8");
  const stats = await stat(target);
  return {
    path: toRel(worktreePath, target),
    content,
    isBinary: false,
    size: stats.size,
  };
}
