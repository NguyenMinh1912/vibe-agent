import "server-only";

import { truncate } from "node:fs/promises";

import { and, eq } from "drizzle-orm";

import { ApiError } from "@/lib/api";
import { db } from "@/lib/db";
import { globalTerminals } from "@/lib/db/schema";
import { processHost } from "@/server/process";
import { type GlobalTerminalDTO } from "@/server/terminal";

import { findProjectById } from "./project.repository";

// Project preview reuses the global-terminal infrastructure so the user can
// watch the script's output in the same dockable terminal panel as any other
// shell. The link from project → terminal is held by `previewProjectId` on
// the global_terminals row, with at most one such terminal per (user,
// project) enforced by a partial unique index.
//
// The preview process is interactive: the wrapped command exec-replaces
// into the user's login shell once the preview script exits, so the
// user can keep typing in the same panel. ProcessHost runs it in PTY
// mode for the same reason — line editing, ANSI, alt-screen all need
// real terminal semantics.

function processNameFor(terminalId: string): string {
  return `vibe-pp-${terminalId.slice(0, 8)}`;
}

function logPathFor(terminalId: string): string {
  return `/tmp/vibe-pp-${terminalId}.log`;
}

// Wraps the user's preview script so it runs inside an interactive login
// shell and the user is dropped back to a shell after it exits — same shape
// as the issue preview command in session.service.ts.
function buildPreviewCommand(script: string): string {
  const escaped = `${script}; exec "$SHELL" -l`.replace(/'/g, `'\\''`);
  return `exec "\${SHELL:-bash}" -lc '${escaped.replace(/'/g, "'\\''")}'`;
}

function toDTO(row: {
  id: string;
  title: string;
  cwd: string;
}): GlobalTerminalDTO {
  return { id: row.id, title: row.title, cwd: row.cwd };
}

export async function findProjectPreviewTerminal(
  userId: string,
  projectId: string,
): Promise<GlobalTerminalDTO | null> {
  const row = await db.query.globalTerminals.findFirst({
    where: and(
      eq(globalTerminals.userId, userId),
      eq(globalTerminals.previewProjectId, projectId),
    ),
  });
  if (!row) return null;
  // If the process died (web restart, manual kill), report null so the
  // UI shows "not running" — clicking start will recreate it.
  if (!processHost.has(row.processName)) return null;
  return toDTO(row);
}

// Starts (or restarts) the project preview. Any existing preview terminal
// for this (user, project) is torn down first so we never leave an orphan
// process or stale row.
export async function startOrRestartProjectPreview(
  userId: string,
  projectId: string,
): Promise<GlobalTerminalDTO> {
  const project = await findProjectById(projectId);
  if (!project) throw ApiError.notFound("Project not found");

  const script = project.previewScript?.trim();
  if (!script) {
    throw ApiError.unprocessable("Project has no preview script configured");
  }

  await stopProjectPreview(userId, projectId);

  const title = `Preview: ${project.key}`;
  const command = buildPreviewCommand(script);

  const [row] = await db
    .insert(globalTerminals)
    .values({
      userId,
      title,
      cwd: project.repoPath,
      previewProjectId: projectId,
      processName: `pending-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    })
    .returning();

  const desiredName = processNameFor(row.id);
  const processName = processHost.has(desiredName)
    ? `vibe-pp-${row.id}`
    : desiredName;

  await db
    .update(globalTerminals)
    .set({ processName, updatedAt: new Date() })
    .where(eq(globalTerminals.id, row.id));

  try {
    // Fresh log so the user doesn't see output from a previous owner
    // of the same row id (the row is freshly inserted but a stale log
    // file from a prior aborted run with the same id could exist).
    await truncate(logPathFor(row.id)).catch(() => undefined);
    await processHost.start({
      name: processName,
      cwd: project.repoPath,
      command,
      logPath: logPathFor(row.id),
      mode: "pty",
    });
  } catch (err) {
    // Roll the row back so a failed spawn doesn't leave a phantom
    // preview tab in the database.
    const handle = processHost.get(processName);
    if (handle) await handle.kill("SIGKILL").catch(() => undefined);
    await db.delete(globalTerminals).where(eq(globalTerminals.id, row.id));
    throw err;
  }

  return { id: row.id, title, cwd: project.repoPath };
}

export async function stopProjectPreview(
  userId: string,
  projectId: string,
): Promise<void> {
  const row = await db.query.globalTerminals.findFirst({
    where: and(
      eq(globalTerminals.userId, userId),
      eq(globalTerminals.previewProjectId, projectId),
    ),
  });
  if (!row) return;
  const handle = processHost.get(row.processName);
  if (handle) await handle.kill("SIGKILL").catch(() => undefined);
  await db.delete(globalTerminals).where(eq(globalTerminals.id, row.id));
}
