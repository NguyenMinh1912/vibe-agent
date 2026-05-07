import "server-only";

import { getHostClient } from "@/server/host";

import type { RunHandle } from "./agent.types";

// `tmuxKillSession` SIGKILLs the pane's descendant tree (claude CLI +
// every tool subprocess) before tearing down the tmux session, so this
// reliably stops the run even though `claude` itself ignores the SIGHUP
// tmux normally sends on kill-session. We mark the handle cancelled and
// leave finalisation to the host's exit-poll, which will notice tmux is
// gone on its next tick and emit the exit chunk; the runner sees the
// chunk + handle.cancelled and finalises as cancelled.
export async function killProcessGroup(handle: RunHandle): Promise<void> {
  handle.cancelled = true;
  await getHostClient().tmuxKillSession(handle.tmuxName);
}
