import { readdir, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { isAbsolute, join, resolve, sep } from "node:path";

import { ApiError } from "@/lib/api";
import type {
  BrowseFolderDTO,
  BrowseFolderQuery,
  FolderEntryDTO,
} from "@/lib/validations/filesystem-schema";

export async function browseFolder(
  input: BrowseFolderQuery,
): Promise<BrowseFolderDTO> {
  const home = homedir();
  const requested = input.path?.trim();
  const target = requested && requested.length > 0 ? requested : home;

  if (!isAbsolute(target)) {
    throw ApiError.badRequest("Path must be absolute");
  }

  const normalized = resolve(target);

  let stats;
  try {
    stats = await stat(normalized);
  } catch {
    throw ApiError.notFound(`Path does not exist: ${normalized}`);
  }
  if (!stats.isDirectory()) {
    throw ApiError.badRequest(`Path is not a directory: ${normalized}`);
  }

  let dirents;
  try {
    dirents = await readdir(normalized, { withFileTypes: true });
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    if (code === "EACCES" || code === "EPERM") {
      throw ApiError.forbidden(`Permission denied: ${normalized}`);
    }
    throw ApiError.internal("Failed to read directory");
  }

  const entries: FolderEntryDTO[] = await Promise.all(
    dirents
      .filter((d) => d.isDirectory() && !d.name.startsWith("."))
      .map(async (d) => {
        const path = join(normalized, d.name);
        let isGitRepo = false;
        try {
          const gitStat = await stat(join(path, ".git"));
          isGitRepo = gitStat.isDirectory() || gitStat.isFile();
        } catch {
          isGitRepo = false;
        }
        return { name: d.name, path, isGitRepo };
      }),
  );

  entries.sort((a, b) => a.name.localeCompare(b.name));

  const parent = computeParent(normalized);

  return { path: normalized, parent, home, entries };
}

function computeParent(path: string): string | null {
  const parent = resolve(path, "..");
  if (parent === path) return null;
  // resolve("/", "..") returns "/" on posix; covered above.
  // On windows, root looks like "C:\\" — parent of root resolves to itself.
  if (parent.endsWith(sep) && parent.length === 1) return parent;
  return parent;
}
