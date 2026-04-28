import "server-only";

import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { homedir } from "node:os";

import { ApiError } from "@/lib/api";
import {
  tmuxBootstrap,
  tmuxHasSession,
  tmuxKillSession,
  tmuxPipePane,
  tmuxSendKeysLiteral,
} from "@/server/sessions/tmux";

// Global terminal sessions are not tied to an issue or a project. They run a
// plain interactive login shell in the user's home directory and live in
// process memory only — there's no DB row. Restarting the server kills them.

const SHELL_COMMAND = 'exec "${SHELL:-bash}" -l';

type GlobalTerminal = {
  id: string;
  tmuxName: string;
  cwd: string;
};

const terminals = new Map<string, GlobalTerminal>();

function tmuxNameFor(id: string): string {
  return `vibe-gt-${id.slice(0, 8)}`;
}

function logPathFor(id: string): string {
  return `/tmp/vibe-gt-${id}.log`;
}

export type GlobalTerminalDTO = {
  id: string;
  cwd: string;
};

export async function createGlobalTerminal(): Promise<GlobalTerminalDTO> {
  const id = randomUUID();
  const cwd = homedir();
  let name = tmuxNameFor(id);
  if (await tmuxHasSession(name)) {
    name = `vibe-gt-${id}`;
  }

  await tmuxBootstrap({
    name,
    cwd,
    command: SHELL_COMMAND,
    initialPrompt: "",
    outputPath: logPathFor(id),
  });

  terminals.set(id, { id, tmuxName: name, cwd });
  return { id, cwd };
}

export async function deleteGlobalTerminal(id: string): Promise<void> {
  const term = terminals.get(id);
  if (!term) throw ApiError.notFound("Terminal not found");
  await tmuxKillSession(term.tmuxName);
  terminals.delete(id);
}

export async function sendGlobalTerminalInput(
  id: string,
  data: string,
): Promise<void> {
  const term = terminals.get(id);
  if (!term) throw ApiError.notFound("Terminal not found");
  await tmuxSendKeysLiteral(term.tmuxName, data);
}

export async function streamGlobalTerminalOutput(
  id: string,
  signal: AbortSignal,
): Promise<ReadableStream<Uint8Array>> {
  const term = terminals.get(id);
  if (!term) throw ApiError.notFound("Terminal not found");

  const file = logPathFor(id);
  const encoder = new TextEncoder();

  // Same approach as session streaming: only re-enable pipe-pane if the log
  // file is missing, since `tmux pipe-pane -o` toggles.
  try {
    const { stat } = await import("node:fs/promises");
    await stat(file);
  } catch {
    await tmuxPipePane(term.tmuxName, file).catch(() => undefined);
  }

  return new ReadableStream<Uint8Array>({
    start(controller) {
      let closed = false;
      const close = () => {
        if (closed) return;
        closed = true;
        try {
          controller.close();
        } catch {
          // already closed
        }
      };

      const startTail = (): ReturnType<typeof spawn> => {
        const proc = spawn("tail", ["-c", "+1", "-f", file], {
          stdio: ["ignore", "pipe", "pipe"],
        });
        proc.stdout.on("data", (chunk: Buffer) => {
          controller.enqueue(
            encoder.encode(`data: ${chunk.toString("base64")}\n\n`),
          );
        });
        proc.on("exit", () => close());
        return proc;
      };

      let tail = startTail();

      const retryTimer = setTimeout(() => {
        if (closed) return;
        if (tail.exitCode !== null) {
          tail = startTail();
        }
      }, 200);

      const heartbeat = setInterval(() => {
        if (closed) return;
        controller.enqueue(encoder.encode(`: ping\n\n`));
      }, 15_000);

      signal.addEventListener("abort", () => {
        clearInterval(heartbeat);
        clearTimeout(retryTimer);
        try {
          tail.kill("SIGTERM");
        } catch {
          // ignore
        }
        close();
      });
    },
  });
}
