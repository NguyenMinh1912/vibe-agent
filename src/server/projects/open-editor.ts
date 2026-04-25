import "server-only";

import { execFile } from "node:child_process";
import { promisify } from "node:util";

import { ApiError } from "@/lib/api";

const execFileP = promisify(execFile);

export async function openProjectInVSCode(repoPath: string): Promise<void> {
  try {
    await execFileP("code", [repoPath]);
  } catch (err) {
    const code = (err as { code?: string } | null)?.code;
    if (code === "ENOENT") {
      throw ApiError.unprocessable(
        "VS Code CLI ('code') is not installed or not on PATH",
      );
    }
    const stderr =
      (err as { stderr?: unknown } | null)?.stderr ??
      (err instanceof Error ? err.message : String(err));
    const text =
      typeof stderr === "string"
        ? stderr
        : stderr instanceof Buffer
          ? stderr.toString("utf8")
          : String(stderr);
    throw ApiError.unprocessable(`Failed to open VS Code: ${text.trim()}`);
  }
}
