import "server-only";

import { tmuxKillSession } from "../tmux";

import type { RunHandle } from "./agent.types";

// Killing the tmux session terminates the bash launcher script and
// every child it spawned (claude CLI plus its tool subprocesses) in
// one shot. We mark the handle cancelled and leave finalisation to the
// runner's exit-file poll, which will notice tmux is gone on its next
// tick and trigger the cancelled-status finalize().
export async function killProcessGroup(handle: RunHandle): Promise<void> {
  handle.cancelled = true;
  await tmuxKillSession(handle.tmuxName);
}
