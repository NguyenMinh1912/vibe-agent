// Lightweight unified-diff parser tailored for `git diff` output. Only
// parses the body of a single file's patch (the "diff --git ..." block from
// the server). Hunk lines beginning with "\" (e.g. "\ No newline at end of
// file") are dropped — they aren't useful in the rendered viewer.

export type DiffLineKind = "context" | "added" | "removed";

export type DiffLine = {
  kind: DiffLineKind;
  oldNumber: number | null;
  newNumber: number | null;
  text: string;
};

export type DiffHunk = {
  header: string;
  oldStart: number;
  oldLines: number;
  newStart: number;
  newLines: number;
  lines: DiffLine[];
};

export type ParsedPatch = {
  hunks: DiffHunk[];
  isBinary: boolean;
};

const HUNK_HEADER_RE = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/;

export function parsePatch(patch: string): ParsedPatch {
  if (!patch) return { hunks: [], isBinary: false };
  if (/^Binary files .* and .* differ$/m.test(patch)) {
    return { hunks: [], isBinary: true };
  }

  const lines = patch.split("\n");
  const hunks: DiffHunk[] = [];
  let current: DiffHunk | null = null;
  let oldNo = 0;
  let newNo = 0;

  for (const line of lines) {
    const headerMatch = HUNK_HEADER_RE.exec(line);
    if (headerMatch) {
      const oldStart = Number.parseInt(headerMatch[1], 10);
      const oldLines = headerMatch[2] ? Number.parseInt(headerMatch[2], 10) : 1;
      const newStart = Number.parseInt(headerMatch[3], 10);
      const newLines = headerMatch[4] ? Number.parseInt(headerMatch[4], 10) : 1;
      current = {
        header: line,
        oldStart,
        oldLines,
        newStart,
        newLines,
        lines: [],
      };
      hunks.push(current);
      oldNo = oldStart;
      newNo = newStart;
      continue;
    }
    if (!current) continue;
    if (line.startsWith("\\")) continue;

    if (line.startsWith("+") && !line.startsWith("+++")) {
      current.lines.push({
        kind: "added",
        oldNumber: null,
        newNumber: newNo,
        text: line.slice(1),
      });
      newNo += 1;
    } else if (line.startsWith("-") && !line.startsWith("---")) {
      current.lines.push({
        kind: "removed",
        oldNumber: oldNo,
        newNumber: null,
        text: line.slice(1),
      });
      oldNo += 1;
    } else if (line.startsWith(" ")) {
      current.lines.push({
        kind: "context",
        oldNumber: oldNo,
        newNumber: newNo,
        text: line.slice(1),
      });
      oldNo += 1;
      newNo += 1;
    }
  }

  return { hunks, isBinary: false };
}
