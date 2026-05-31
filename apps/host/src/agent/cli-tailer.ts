import { open, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";

import type { CliTailStartRequest } from "@vibe/host-protocol";

import { appendAgentEvent } from "../db";
import { createLogger } from "../lib/log";

const log = createLogger("cli-tailer");

/**
 * Host-side counterpart to the web's `cli-transcript.ts` watcher. For a
 * `cli`-runtime session the host spawned as a PTY, this tails claude's
 * JSONL transcript and feeds each assistant/user line into the host's
 * `agent_events` + `event_outbox` store (via {@link appendAgentEvent}),
 * exactly like the SDK runner does for its `query()` messages. The
 * existing outbox relay then ships them to the web ingest endpoint,
 * where run-status derivation + finalisation (issue comment,
 * auto-commit) happen — so this tailer is intentionally "dumb": it only
 * mirrors transcript lines into the durable event pipeline.
 *
 * In-memory only: a tailer dies with the host process, same as an SDK
 * run. The web reconciler handles orphaned sessions on restart.
 */

// Poll cadence — claude flushes its JSONL as it works; a short poll
// keeps the web timeline close to live without fs.watch's cross-platform
// flakiness (notably under WSL). Mirrors the web watcher's interval.
const POLL_MS = 400;

type StoredEvent =
  | {
      type: "assistant";
      message: unknown;
      session_id: string;
      parent_tool_use_id: null;
      uuid: string;
    }
  | {
      type: "user";
      message: unknown;
      session_id: string;
      parent_tool_use_id: null;
      uuid: string;
    }
  // claude's auto-generated session title — relayed so the web ingest can
  // mirror it onto conversation issues (VIBE-307). Metadata, not a timeline
  // event: ingest routes it and skips persistence/broadcast.
  | { type: "ai-title"; aiTitle: string; session_id: string };

const tailers = new Map<string, { stop: () => void }>();

/** Absolute path of claude's transcript for a session. */
function transcriptPath(args: CliTailStartRequest): string {
  const base =
    args.configDir && args.configDir.trim().length > 0
      ? args.configDir
      : join(homedir(), ".claude");
  // claude encodes the project dir by replacing every non-alphanumeric
  // char in the absolute cwd with "-" (so "/" and "." both become "-").
  const slug = args.cwd.replace(/[^a-zA-Z0-9]/g, "-");
  return join(base, "projects", slug, `${args.claudeSessionId}.jsonl`);
}

// Map a raw transcript line to the stored event shape the web pipeline
// (event store, timeline, currentTask extractor, CLI status derivation)
// understands, plus the `ai-title` metadata event the web ingest routes to
// conversation auto-titling (VIBE-307). Returns null for line types we don't
// surface (queue-operation, attachment, summary, …). Mirrors the web
// watcher's handling so in-process and paired CLI behave identically.
function mapLine(d: Record<string, unknown>): StoredEvent | null {
  const type = d.type;
  const uuid = typeof d.uuid === "string" ? d.uuid : "";
  const sessionId = typeof d.sessionId === "string" ? d.sessionId : "";
  if ((type === "assistant" || type === "user") && d.message) {
    return {
      type,
      message: d.message,
      session_id: sessionId,
      parent_tool_use_id: null,
      uuid,
    };
  }
  if (type === "ai-title" && typeof d.aiTitle === "string") {
    return { type: "ai-title", aiTitle: d.aiTitle, session_id: sessionId };
  }
  return null;
}

export function startCliTail(args: CliTailStartRequest): void {
  if (tailers.has(args.sessionId)) return;
  const filePath = transcriptPath(args);

  let offset = 0;
  let buffer = "";
  let stopped = false;
  let draining = false;
  // Synthetic monotonic counter for the unique (session_id, ndjson_offset)
  // constraint — bytes aren't meaningful here, only ordering.
  let ndjsonOffset = 0;

  function handleLine(line: string): void {
    let parsed: unknown;
    try {
      parsed = JSON.parse(line);
    } catch {
      return; // partial / malformed line — skip
    }
    if (!parsed || typeof parsed !== "object") return;

    const event = mapLine(parsed as Record<string, unknown>);
    if (!event) return;

    ndjsonOffset += 1;
    try {
      appendAgentEvent({
        sessionId: args.sessionId,
        payload: event,
        ndjsonOffset,
      });
    } catch (err) {
      log.error("failed to persist transcript event", err);
    }
  }

  async function tick(): Promise<void> {
    if (stopped || draining) return;
    let size: number;
    try {
      const st = await stat(filePath);
      size = st.size;
    } catch {
      return; // not created yet (claude writes it shortly after launch)
    }
    if (size <= offset) return;

    draining = true;
    try {
      const length = size - offset;
      const buf = Buffer.alloc(length);
      const fh = await open(filePath, "r");
      try {
        await fh.read(buf, 0, length, offset);
      } finally {
        await fh.close();
      }
      offset = size;
      buffer += buf.toString("utf8");

      let nl: number;
      while ((nl = buffer.indexOf("\n")) >= 0) {
        const line = buffer.slice(0, nl);
        buffer = buffer.slice(nl + 1);
        if (line.trim().length > 0) handleLine(line);
      }
    } catch (err) {
      log.error("transcript tail read failed", err);
    } finally {
      draining = false;
    }
  }

  const timer = setInterval(() => void tick(), POLL_MS);
  tailers.set(args.sessionId, {
    stop: () => {
      if (stopped) return;
      stopped = true;
      clearInterval(timer);
      tailers.delete(args.sessionId);
    },
  });
  log.info(`started cli tailer for ${args.sessionId} (${filePath})`);
}

export function stopCliTail(sessionId: string): void {
  tailers.get(sessionId)?.stop();
}
