import { execFile } from "node:child_process";
import { stat } from "node:fs/promises";
import { basename } from "node:path";
import { promisify } from "node:util";

import type {
  ProjectFileEntry,
  SearchProjectFilesRequest,
} from "@vibe/host-protocol";

import { HostError } from "../lib/error";

const execFileP = promisify(execFile);

// Repos with hundreds of thousands of tracked files would otherwise blow
// out the default 1MB exec buffer. 16MB comfortably covers the largest
// monorepos we expect to see.
const MAX_BUFFER = 16 * 1024 * 1024;

export async function searchProjectFiles(
  input: SearchProjectFilesRequest,
): Promise<ProjectFileEntry[]> {
  const { repoPath, query, limit } = input;

  try {
    const s = await stat(repoPath);
    if (!s.isDirectory()) {
      throw HostError.badRequest("repoPath is not a directory");
    }
  } catch (err) {
    if (err instanceof HostError) throw err;
    throw HostError.notFound(`repoPath does not exist: ${repoPath}`);
  }

  let lines: string[];
  try {
    const { stdout } = await execFileP(
      "git",
      [
        "-C",
        repoPath,
        "ls-files",
        "--cached",
        "--others",
        "--exclude-standard",
      ],
      { encoding: "utf8", maxBuffer: MAX_BUFFER },
    );
    lines = stdout.split("\n").filter(Boolean);
  } catch {
    // Not a git repo, or git failed — return empty rather than 500ing.
    return [];
  }

  const needle = query?.trim().toLowerCase() ?? "";
  const filtered = needle
    ? lines.filter((p) => p.toLowerCase().includes(needle))
    : lines;

  // Score by where the match landed: basename prefix > basename infix >
  // path infix > unranked. Ties broken by shorter path.
  const scored = filtered.map((path) => {
    const lp = path.toLowerCase();
    const lb = basename(lp);
    let score = 0;
    if (needle) {
      if (lb.startsWith(needle)) score = 3;
      else if (lb.includes(needle)) score = 2;
      else if (lp.includes(needle)) score = 1;
    }
    return { path, score };
  });

  scored.sort((a, b) => b.score - a.score || a.path.length - b.path.length);

  return scored.slice(0, limit).map(({ path }) => ({
    path,
    name: basename(path),
  }));
}
