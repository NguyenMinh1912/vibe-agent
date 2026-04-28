import "server-only";

import { execFile } from "node:child_process";
import { promisify } from "node:util";

import { ApiError } from "@/lib/api";

const execFileP = promisify(execFile);

export type OpenEditorResult = {
  /**
   * When set, the client should navigate to this URL so the user's *local*
   * VS Code (with the Remote-SSH extension) handles the request and opens
   * the worktree on the remote host. When `null`, VS Code has already been
   * spawned on this server.
   */
  url: string | null;
};

/**
 * Build a `vscode://` URL that the user's local VS Code resolves through the
 * Remote-SSH extension. Form: `vscode://vscode-remote/ssh-remote+<host>/<abs-path>`.
 *
 * `path` is expected to be an absolute path on the remote host. We URL-encode
 * the host (so `user@host:port` works) and percent-encode unsafe characters in
 * the path while leaving the path separators intact.
 */
export function buildVSCodeRemoteUrl(sshHost: string, path: string): string {
  const encodedHost = encodeURIComponent(sshHost);
  // Ensure the path begins with a single leading slash, then encode each
  // segment so spaces / unicode survive the round-trip.
  const normalized = path.startsWith("/") ? path : `/${path}`;
  const encodedPath = normalized
    .split("/")
    .map((seg) => encodeURIComponent(seg))
    .join("/");
  return `vscode://vscode-remote/ssh-remote+${encodedHost}${encodedPath}`;
}

/**
 * Open a worktree in VS Code. When `sshHost` is set, returns a vscode-remote
 * URL for the client to open (so the user's local VS Code drives the SSH
 * connection). Otherwise, spawns the `code` CLI on this server.
 */
export async function openInVSCode(
  path: string,
  options: { sshHost?: string | null } = {},
): Promise<OpenEditorResult> {
  if (options.sshHost) {
    return { url: buildVSCodeRemoteUrl(options.sshHost, path) };
  }

  try {
    await execFileP("code", [path]);
    return { url: null };
  } catch (err) {
    const code = (err as { code?: string } | null)?.code;
    if (code === "ENOENT") {
      throw ApiError.unprocessable(
        "VS Code CLI ('code') is not installed or not on PATH. " +
          "If this server is remote, configure the project's SSH host to " +
          "open VS Code on your local machine instead.",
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
