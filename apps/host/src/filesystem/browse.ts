import { readdir, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { isAbsolute, join, resolve, sep } from "node:path";

import type {
  BrowseFolderRequest,
  BrowseFolderResponse,
  FolderEntry,
} from "@vibe/host-protocol";

import { HostError } from "../lib/error";
import { normalizeAbsolutePath } from "../lib/path-validator";

export async function browseFolder(
  input: BrowseFolderRequest,
): Promise<BrowseFolderResponse> {
  const home = homedir();
  const requested = input.path?.trim();
  // Default to the user's home directory when no path is supplied —
  // matches the legacy HTTP behavior (operators wanted "open the
  // browser anywhere" to land in $HOME, not 500).
  const target = requested && requested.length > 0 ? requested : home;
  const normalized = isAbsolute(target)
    ? resolve(target)
    : normalizeAbsolutePath(target, "Path");

  let stats;
  try {
    stats = await stat(normalized);
  } catch {
    throw HostError.notFound(`Path does not exist: ${normalized}`);
  }
  if (!stats.isDirectory()) {
    throw HostError.badRequest(`Path is not a directory: ${normalized}`);
  }

  let dirents;
  try {
    dirents = await readdir(normalized, { withFileTypes: true });
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    if (code === "EACCES" || code === "EPERM") {
      throw HostError.forbidden(`Permission denied: ${normalized}`);
    }
    throw HostError.internal("Failed to read directory");
  }

  const entries: FolderEntry[] = await Promise.all(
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
  if (parent.endsWith(sep) && parent.length === 1) return parent;
  return parent;
}
