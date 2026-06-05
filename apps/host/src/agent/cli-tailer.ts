import { open, readdir, stat } from "node:fs/promises";
import { join } from "node:path";

import type {
  InteractiveCliAdapter,
  TranscriptCoords,
  TranscriptLocator,
} from "@vibe/cli-agents";
import { getCliAdapter } from "@vibe/cli-agents";
import type { CliTailStartRequest } from "@vibe/host-protocol";

import { appendAgentEvent } from "../db";
import { createLogger } from "../lib/log";

const log = createLogger("cli-tailer");

/**
 * Host-side counterpart to the web's `cli-transcript.ts` watcher. For an
 * interactive-CLI session the host spawned as a PTY, this tails the CLI's
 * JSONL transcript and feeds each assistant/user line (and the auto-title)
 * into the host's `agent_events` + `event_outbox` store (via
 * {@link appendAgentEvent}), exactly like the SDK runner does for its
 * `query()` messages. The existing outbox relay then ships them to the web
 * ingest endpoint, where run-status derivation + finalisation (issue
 * comment, auto-commit) happen — so this tailer is intentionally "dumb": it
 * only mirrors transcript lines into the durable event pipeline.
 *
 * The CLI-specific bits (transcript location + line parsing) come from the
 * runtime's {@link InteractiveCliAdapter}; the poll/tail loop is neutral.
 *
 * In-memory only: a tailer dies with the host process, same as an SDK run.
 * The web reconciler handles orphaned sessions on restart.
 */

// Poll cadence — the CLI flushes its JSONL as it works; a short poll keeps
// the web timeline close to live without fs.watch's cross-platform flakiness
// (notably under WSL). Mirrors the web watcher's interval.
const POLL_MS = 400;

// The auto-title event shape the web ingest mirrors onto conversation issues
// (VIBE-307). Metadata, not a timeline event: ingest routes it and skips
// persistence/broadcast.
type RelayedAiTitle = { type: "ai-title"; aiTitle: string; session_id: string };

// A turn-lifecycle marker for CLIs (codex) whose status / final-message /
// discovered session id ride on transcript lines that carry NO timeline
// event (codex `task_started`/`task_complete`/`session_meta`). Without this
// the host's event-only relay would drop them and the web ingest could never
// finalise a codex turn. Like `ai-title`, it's metadata: ingest routes it to
// status/turn finalisation and skips persistence/broadcast. (claude never
// emits one — its status always rides on an assistant event line.)
type RelayedCliTurn = {
  type: "cli-turn";
  status: "running" | "succeeded" | null;
  turnText: string | null;
  agentSessionId: string | null;
  session_id: string;
};

const tailers = new Map<string, { stop: () => void }>();

async function resolveLocatorPath(
  locator: TranscriptLocator,
): Promise<string | null> {
  if (locator.kind === "file") return locator.path;
  return findNewestMatch(locator.dir, locator.prefix, locator.suffix);
}

async function findNewestMatch(
  dir: string,
  prefix: string,
  suffix: string,
): Promise<string | null> {
  let best: { path: string; mtimeMs: number } | null = null;
  async function walk(current: string): Promise<void> {
    let entries;
    try {
      entries = await readdir(current, { withFileTypes: true });
    } catch {
      return; // dir not created yet / unreadable
    }
    for (const entry of entries) {
      const full = join(current, entry.name);
      if (entry.isDirectory()) {
        await walk(full);
      } else if (
        entry.isFile() &&
        entry.name.startsWith(prefix) &&
        entry.name.endsWith(suffix)
      ) {
        try {
          const st = await stat(full);
          if (!best || st.mtimeMs > best.mtimeMs) {
            best = { path: full, mtimeMs: st.mtimeMs };
          }
        } catch {
          // raced with a delete — skip
        }
      }
    }
  }
  await walk(dir);
  return best ? (best as { path: string }).path : null;
}

export function startCliTail(args: CliTailStartRequest): void {
  if (tailers.has(args.sessionId)) return;
  const adapter: InteractiveCliAdapter | undefined = getCliAdapter(args.runtime);
  if (!adapter) {
    log.error("no cli adapter for runtime", new Error(args.runtime), {
      sessionId: args.sessionId,
    });
    return;
  }
  const coords: TranscriptCoords = {
    agentSessionId: args.agentSessionId,
    cwd: args.cwd,
    stateDir: args.stateDir,
    configDir: args.configDir,
  };
  const locator = adapter.locateTranscript(coords);

  let filePath: string | null = null;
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
    const result = adapter!.parseLine(parsed);
    if (!result) return;

    // Relay the assistant/user event and the auto-title as separate outbox
    // entries — the web ingest persists the former and mirrors the latter.
    const payloads: Array<object> = [];
    if (result.event) payloads.push(result.event);
    if (result.title != null) {
      const aiTitle: RelayedAiTitle = {
        type: "ai-title",
        aiTitle: result.title,
        session_id: coords.agentSessionId ?? "",
      };
      payloads.push(aiTitle);
    }
    // Control lines carry turn lifecycle (status / final text / discovered
    // session id) but no timeline event (codex). Relay them as a marker so
    // the web ingest can drive run-status + finalisation; an event-bearing
    // line already carries its status, so no marker is needed there.
    if (
      !result.event &&
      (result.status != null ||
        result.turnText != null ||
        result.agentSessionId != null)
    ) {
      const turn: RelayedCliTurn = {
        type: "cli-turn",
        status: result.status ?? null,
        turnText: result.turnText ?? null,
        agentSessionId: result.agentSessionId ?? null,
        session_id: coords.agentSessionId ?? "",
      };
      payloads.push(turn);
    }

    for (const payload of payloads) {
      ndjsonOffset += 1;
      try {
        appendAgentEvent({
          sessionId: args.sessionId,
          payload,
          ndjsonOffset,
        });
      } catch (err) {
        log.error("failed to persist transcript event", err);
      }
    }
  }

  async function tick(): Promise<void> {
    if (stopped || draining) return;
    if (!filePath) {
      filePath = await resolveLocatorPath(locator);
      if (!filePath) return; // transcript not created yet
    }
    let size: number;
    try {
      const st = await stat(filePath);
      size = st.size;
    } catch {
      return; // not created yet (the CLI writes it shortly after launch)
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
  log.info(`started cli tailer for ${args.sessionId} (${locator.kind})`);
}

export function stopCliTail(sessionId: string): void {
  tailers.get(sessionId)?.stop();
}
