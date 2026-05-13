import type {
  OpenEditorRequest,
  OpenEditorResponse,
} from "@vibe/host-protocol";

import { HostError } from "./lib/error";
import { extractStderrTrimmed, isMissingBinary, runCommand } from "./lib/shell";

/**
 * Build a `vscode://` URL that the user's local VS Code resolves through
 * the Remote-SSH extension. Form:
 * `vscode://vscode-remote/ssh-remote+<host>/<abs-path>`.
 */
export function buildVSCodeRemoteUrl(sshHost: string, path: string): string {
  const encodedHost = encodeURIComponent(sshHost);
  const normalized = path.startsWith("/") ? path : `/${path}`;
  const encodedPath = normalized
    .split("/")
    .map((seg) => encodeURIComponent(seg))
    .join("/");
  return `vscode://vscode-remote/ssh-remote+${encodedHost}${encodedPath}`;
}

export async function openInVSCode(
  input: OpenEditorRequest,
): Promise<OpenEditorResponse> {
  if (input.sshHost) {
    return { url: buildVSCodeRemoteUrl(input.sshHost, input.path) };
  }

  try {
    await runCommand("code", [input.path]);
    return { url: null };
  } catch (err) {
    if (isMissingBinary(err)) {
      throw HostError.unprocessable(
        "VS Code CLI ('code') is not installed or not on PATH. " +
          "If this server is remote, configure the project's SSH host to " +
          "open VS Code on your local machine instead.",
      );
    }
    throw HostError.unprocessable(
      `Failed to open VS Code: ${extractStderrTrimmed(err)}`,
    );
  }
}
