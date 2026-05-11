import "server-only";

import { spawn } from "node:child_process";
import { homedir } from "node:os";

import { and, eq } from "drizzle-orm";

import { ApiError } from "@/lib/api";
import { db } from "@/lib/db";
import { globalTerminals } from "@/lib/db/schema";
import { currentHostId } from "@/server/host/context";
import {
  tmuxBootstrap,
  tmuxHasSession,
  tmuxKillSession,
  tmuxPipePane,
  tmuxSendKeysLiteral,
} from "@/server/sessions/tmux";

// Global terminal sessions are not tied to an issue or a project. Each tab is
// persisted as a `global_terminals` row so it survives page refreshes and is
// visible from any device. The actual interactive process lives in tmux on
// the server; the in-memory map below is just a hot cache that's lazily
// rehydrated from the DB after a server restart.

// Conventions exported for the HTTP HostClient impl to reuse — both the
// in-process and HTTP paths should pick the same name and log path so a
// terminal created via one can be talked to via the other.
export const GLOBAL_TERMINAL_SHELL_COMMAND = 'exec "${SHELL:-bash}" -l';

export function globalTerminalTmuxName(id: string): string {
  return `vibe-gt-${id.slice(0, 8)}`;
}

export function globalTerminalLogPath(id: string): string {
  return `/tmp/vibe-gt-${id}.log`;
}

const SHELL_COMMAND = GLOBAL_TERMINAL_SHELL_COMMAND;

type CachedTerminal = {
  id: string;
  userId: string;
  tmuxName: string;
  cwd: string;
};

const terminals = new Map<string, CachedTerminal>();

function tmuxNameFor(id: string): string {
  return globalTerminalTmuxName(id);
}

function logPathFor(id: string): string {
  return globalTerminalLogPath(id);
}

export type GlobalTerminalDTO = {
  id: string;
  title: string;
  cwd: string;
};

function toDTO(row: {
  id: string;
  title: string;
  cwd: string;
}): GlobalTerminalDTO {
  return { id: row.id, title: row.title, cwd: row.cwd };
}

// Ensure the tmux session backing this terminal exists. tmux dies when the
// host reboots (or someone runs `tmux kill-server`); in that case the DB row
// outlives it and we transparently recreate the session under the same name.
// Scrollback is lost but the tab identity and title are preserved.
async function ensureTmux(term: CachedTerminal): Promise<void> {
  if (await tmuxHasSession(term.tmuxName)) return;
  await tmuxBootstrap({
    name: term.tmuxName,
    cwd: term.cwd,
    command: SHELL_COMMAND,
    initialPrompt: "",
    outputPath: logPathFor(term.id),
    pipeDelayMs: 800,
  });
}

// Scope every read to the caller's user id so a UUID guess can't reach
// another user's terminals. The DB index on user_id keeps this cheap.
async function loadTerminal(
  id: string,
  userId: string,
): Promise<CachedTerminal> {
  const cached = terminals.get(id);
  if (cached && cached.userId === userId) return cached;
  const row = await db.query.globalTerminals.findFirst({
    where: and(eq(globalTerminals.id, id), eq(globalTerminals.userId, userId)),
  });
  if (!row) throw ApiError.notFound("Terminal not found");
  const term: CachedTerminal = {
    id: row.id,
    userId: row.userId,
    tmuxName: row.tmuxName,
    cwd: row.cwd,
  };
  terminals.set(id, term);
  return term;
}

export async function listGlobalTerminals(
  userId: string,
): Promise<GlobalTerminalDTO[]> {
  // Each terminal is tied to the host its tmux session lives on
  // (`global_terminals.host_id`). When the user has a host selected
  // we only surface terminals that belong to it — otherwise the panel
  // would lie about reality since attaching to a tmux on another
  // machine is impossible. With no selection, show legacy terminals
  // whose host_id is null so existing single-host installs aren't
  // affected.
  const ambientHostId = currentHostId();
  const hostFilter = ambientHostId
    ? eq(globalTerminals.hostId, ambientHostId)
    : undefined;
  const where = hostFilter
    ? and(eq(globalTerminals.userId, userId), hostFilter)
    : eq(globalTerminals.userId, userId);
  const rows = await db
    .select()
    .from(globalTerminals)
    .where(where)
    .orderBy(globalTerminals.createdAt);
  return rows.map(toDTO);
}

export async function createGlobalTerminal(
  userId: string,
  input: { title?: string; cwd?: string } = {},
): Promise<GlobalTerminalDTO> {
  const cwd = input.cwd?.trim() || homedir();
  const title = input.title?.trim() || "Terminal";

  // Stamp the host this terminal is bound to. `currentHostId()` is
  // set by the route's `withHostContext` wrapper. Operations against
  // this row (delete, attach, send-input, stream) need the host id
  // later to know which machine's tmux owns the session.
  const hostId = currentHostId() ?? null;
  // Insert first to claim a UUID and reserve a unique tmux name.
  const [row] = await db
    .insert(globalTerminals)
    .values({
      userId,
      title,
      cwd,
      hostId,
      // Placeholder; replaced below once we know the row id.
      tmuxName: `pending-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    })
    .returning();

  const desiredName = tmuxNameFor(row.id);
  // Avoid colliding with an orphaned tmux session left by a previous run.
  const tmuxName = (await tmuxHasSession(desiredName))
    ? `vibe-gt-${row.id}`
    : desiredName;

  await db
    .update(globalTerminals)
    .set({ tmuxName, updatedAt: new Date() })
    .where(eq(globalTerminals.id, row.id));

  await tmuxBootstrap({
    name: tmuxName,
    cwd,
    command: SHELL_COMMAND,
    initialPrompt: "",
    outputPath: logPathFor(row.id),
    pipeDelayMs: 800,
  });

  terminals.set(row.id, { id: row.id, userId, tmuxName, cwd });
  return { id: row.id, title, cwd };
}

export async function renameGlobalTerminal(
  id: string,
  userId: string,
  title: string,
): Promise<GlobalTerminalDTO> {
  const [row] = await db
    .update(globalTerminals)
    .set({ title, updatedAt: new Date() })
    .where(and(eq(globalTerminals.id, id), eq(globalTerminals.userId, userId)))
    .returning();
  if (!row) throw ApiError.notFound("Terminal not found");
  return toDTO(row);
}

export async function deleteGlobalTerminal(
  id: string,
  userId: string,
): Promise<void> {
  const row = await db.query.globalTerminals.findFirst({
    where: and(eq(globalTerminals.id, id), eq(globalTerminals.userId, userId)),
  });
  if (!row) throw ApiError.notFound("Terminal not found");
  await tmuxKillSession(row.tmuxName);
  await db
    .delete(globalTerminals)
    .where(and(eq(globalTerminals.id, id), eq(globalTerminals.userId, userId)));
  terminals.delete(id);
}

export async function sendGlobalTerminalInput(
  id: string,
  userId: string,
  data: string,
): Promise<void> {
  const term = await loadTerminal(id, userId);
  await ensureTmux(term);
  await tmuxSendKeysLiteral(term.tmuxName, data);
}

export async function streamGlobalTerminalOutput(
  id: string,
  userId: string,
  signal: AbortSignal,
): Promise<ReadableStream<Uint8Array>> {
  const term = await loadTerminal(id, userId);
  await ensureTmux(term);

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
