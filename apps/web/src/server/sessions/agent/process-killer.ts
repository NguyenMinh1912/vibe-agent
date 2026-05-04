import "server-only";

import { getHostClient } from "@/server/host";

import type { RunHandle } from "./agent.types";

// Killing the tmux session terminates the bash launcher script and
// every child it spawned (claude CLI plus its tool subprocesses) in
// one shot. We mark the handle cancelled and leave finalisation to the
// host's exit-poll, which will notice tmux is gone on its next tick and
// emit the exit chunk; the runner sees the chunk + handle.cancelled
// and finalises as cancelled.
export async function killProcessGroup(handle: RunHandle): Promise<void> {
  handle.cancelled = true;
  await getHostClient().tmuxKillSession(handle.tmuxName);
}
