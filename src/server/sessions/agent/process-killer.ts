import "server-only";

import type { RunHandle } from "./agent.types";

// Negative pid targets the whole process group, so any subprocess claude
// spawned (tool-call shells, MCP servers, etc.) gets the signal too. With
// just `proc.kill()` those children would survive and keep the run alive.
export async function killProcessGroup(handle: RunHandle): Promise<void> {
  handle.cancelled = true;
  const pid = handle.proc.pid;
  if (typeof pid !== "number" || pid <= 0) return;

  const send = (signal: NodeJS.Signals) => {
    try {
      process.kill(-pid, signal);
    } catch {
      // process or group already gone
    }
  };

  send("SIGTERM");

  // claude CLI may ignore or be slow to handle SIGTERM (e.g. mid tool call).
  // Wait briefly for a clean exit, then SIGKILL the group so the Stop button
  // is guaranteed to actually stop the run.
  await new Promise<void>((resolve) => {
    if (handle.proc.exitCode !== null || handle.proc.signalCode !== null) {
      resolve();
      return;
    }
    const onExit = () => {
      clearTimeout(timer);
      resolve();
    };
    handle.proc.once("exit", onExit);
    const timer = setTimeout(() => {
      handle.proc.off("exit", onExit);
      send("SIGKILL");
      resolve();
    }, 3000);
  });
}
