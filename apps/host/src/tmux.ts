import { HostError } from "./lib/error";
import {
  extractStderrTrimmed,
  isMissingBinary,
  runCommand,
} from "./lib/shell";
import { shellQuote } from "./lib/shell-quote";
import { TMUX_BOOTSTRAP_RENDER_WAIT_MS } from "./lib/timings";

export async function tmuxHasSession(name: string): Promise<boolean> {
  try {
    await runCommand("tmux", ["has-session", "-t", name]);
    return true;
  } catch {
    return false;
  }
}

export async function tmuxNewSession({
  name,
  cwd,
  command,
}: {
  name: string;
  cwd: string;
  command: string;
}): Promise<void> {
  try {
    await runCommand("tmux", [
      "new-session",
      "-d",
      "-s",
      name,
      "-c",
      cwd,
      command,
    ]);
  } catch (err) {
    throw tmuxError(err);
  }
}

export async function tmuxKillSession(name: string): Promise<void> {
  // tmux kill-session only sends SIGHUP to the pane processes, which the
  // headless `claude` Node CLI ignores — so cancelling a run would leave
  // the agent (and its tool subprocesses) running until they finished
  // naturally. Walk the pane's child tree and SIGKILL every descendant
  // first; then drop the tmux session for cleanup.
  const panePids = await listPanePidsForSession(name);
  for (const pid of panePids) {
    await killProcessTree(pid);
  }
  try {
    await runCommand("tmux", ["kill-session", "-t", name]);
  } catch {
    // Idempotent — silently ignore if it's already gone.
  }
}

async function listPanePidsForSession(name: string): Promise<number[]> {
  try {
    const { stdout } = await runCommand("tmux", [
      "list-panes",
      "-s",
      "-t",
      name,
      "-F",
      "#{pane_pid}",
    ]);
    return stdout
      .split("\n")
      .map((s) => Number.parseInt(s.trim(), 10))
      .filter((n) => Number.isFinite(n) && n > 0);
  } catch {
    return [];
  }
}

async function killProcessTree(pid: number): Promise<void> {
  let children: number[] = [];
  try {
    const { stdout } = await runCommand("pgrep", ["-P", String(pid)]);
    children = stdout
      .split("\n")
      .map((s) => Number.parseInt(s.trim(), 10))
      .filter((n) => Number.isFinite(n) && n > 0);
  } catch {
    // pgrep exits 1 when no matches — treat as "no children".
  }
  for (const child of children) {
    await killProcessTree(child);
  }
  try {
    process.kill(pid, "SIGKILL");
  } catch {
    // Already gone.
  }
}

export async function tmuxSendKeysLiteral(
  name: string,
  data: string,
): Promise<void> {
  try {
    await runCommand("tmux", ["send-keys", "-t", name, "-l", "--", data]);
  } catch (err) {
    throw tmuxError(err);
  }
}

export async function tmuxSendKeyRaw(
  name: string,
  key: string,
): Promise<void> {
  try {
    await runCommand("tmux", ["send-keys", "-t", name, "--", key]);
  } catch (err) {
    throw tmuxError(err);
  }
}

export async function tmuxPipePane(
  name: string,
  outputPath: string,
): Promise<void> {
  // tmux's pipe-pane shell-command argument is run through /bin/sh -c by
  // tmux itself, so any shell metacharacters in `outputPath` would be
  // interpreted (e.g. `; rm -rf /`). Callers today supply paths derived
  // from server-side templates, but we still single-quote-escape so a
  // future caller — or a misconfigured path — can't slip a payload in.
  // `name` is passed as a tmux argv (not re-shelled), so it doesn't need
  // the same treatment.
  try {
    await runCommand("tmux", [
      "pipe-pane",
      "-o",
      "-t",
      name,
      `cat >> ${shellQuote(outputPath)}`,
    ]);
  } catch (err) {
    throw tmuxError(err);
  }
}

export async function tmuxBootstrap({
  name,
  cwd,
  command,
  initialPrompt,
  outputPath,
  pipeDelayMs = 0,
}: {
  name: string;
  cwd: string;
  command: string;
  initialPrompt: string;
  outputPath: string;
  pipeDelayMs?: number;
}): Promise<void> {
  await tmuxNewSession({ name, cwd, command });
  // Wait before enabling pipe-pane so that shell/tool initialization
  // sequences are not captured in the log and replayed as garbage text.
  if (pipeDelayMs > 0) {
    await new Promise((r) => setTimeout(r, pipeDelayMs));
  }
  await tmuxPipePane(name, outputPath);
  // Give the spawned CLI a moment to render its prompt before we type.
  const remainingWait = Math.max(0, TMUX_BOOTSTRAP_RENDER_WAIT_MS - pipeDelayMs);
  if (remainingWait > 0) {
    await new Promise((r) => setTimeout(r, remainingWait));
  }
  if (initialPrompt.trim().length > 0) {
    await tmuxSendKeysLiteral(name, initialPrompt);
    await tmuxSendKeyRaw(name, "Enter");
  }
}

function tmuxError(err: unknown): HostError {
  if (isMissingBinary(err)) {
    return HostError.unprocessable("tmux is not installed on the server");
  }
  return HostError.unprocessable(`tmux command failed: ${extractStderrTrimmed(err)}`);
}
