import { stat } from "node:fs/promises";
import { basename } from "node:path";

import type {
  ProjectFileEntry,
  SearchProjectFilesRequest,
} from "@vibe/host-protocol";

import { HostError } from "../lib/error";
import { LARGE_MAX_BUFFER, runCommand } from "../lib/shell";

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
    const { stdout } = await runCommand(
      "git",
      [
        "-C",
        repoPath,
        "ls-files",
        "--cached",
        "--others",
        "--exclude-standard",
      ],
      { maxBuffer: LARGE_MAX_BUFFER },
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
