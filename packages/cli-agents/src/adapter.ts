import type { AgentRuntimeId } from "@vibe/host-protocol";

/**
 * Everything that varies between interactive coding CLIs (claude, codex,
 * …) captured behind one interface. Implementations are PURE — no DB, no
 * `server-only`, no process side-effects (no fs writes; `buildLaunch`
 * returns a *spec* of files/dirs the caller writes) — so this package can
 * be imported from BOTH `apps/web` (the transcript watcher + launch
 * dispatch + ingest finalise) and `apps/host` (the paired-host tailer).
 *
 * The generic engine lives web-side (`apps/web/src/server/sessions`); it
 * owns the DB writes, fs reads, comment posting and auto-commit. The
 * adapter only *shapes* agent-neutral inputs into the agent's flags / env
 * / files (`buildLaunch`), tells the engine where the transcript is
 * (`locateTranscript`), and interprets transcript lines (`parseLine`).
 * Adding a new CLI = one new adapter file + one enum value + one
 * `register()` call.
 */
export interface InteractiveCliAdapter {
  /** Runtime id this adapter handles ("cli" = claude, "codex", future). */
  readonly id: AgentRuntimeId;

  // ---- launch (runs in web's session.service) -------------------------
  /** Build the PTY launch command + env (+ files/dirs to seed) for a new run. */
  buildLaunch(args: CliLaunchArgs): CliLaunch;
  /** Build the launch that resumes an existing conversation by id. */
  buildResume(args: CliResumeArgs): CliLaunch;

  // ---- transcript (runs in BOTH web watcher and host tailer) ----------
  /** Where the run's transcript will be — a concrete file or a dir to watch. */
  locateTranscript(coords: TranscriptCoords): TranscriptLocator;
  /**
   * Interpret one transcript JSON value into the engine-neutral pieces it
   * drives: a timeline event, a turn-status signal, the turn's final-message
   * text, an auto-title, and/or the CLI's own discovered session id. Returns
   * null for lines that carry none of these. May be fed a raw transcript
   * line (in-process watcher / host tailer) OR a previously-mapped stored
   * event (web ingest of relayed events) — adapters tolerate both.
   */
  parseLine(raw: unknown): ParsedLine | null;
}

/** Agent execution mode (mirrors the web's AgentExecutionMode). */
export type CliExecutionMode = "plan" | "execute" | "ask";

/**
 * claude `--permission-mode` values. claude-specific, passed through
 * opaquely; other adapters ignore it and derive sandboxing from the
 * execution mode.
 */
export type CliPermissionMode =
  | "acceptEdits"
  | "auto"
  | "bypassPermissions"
  | "default"
  | "dontAsk"
  | "plan";

/**
 * Turn lifecycle an interactive CLI reports — a subset of the web's
 * AgentRunStatus. A finished turn maps to "succeeded" (not "idle") so the
 * CLI runtime reports the same terminal status as the SDK runtime.
 */
export type CliTurnStatus = "running" | "succeeded";

export type CliLaunchArgs = {
  /**
   * A freshly-generated session id (uuid) the engine produced. The adapter
   * decides whether to pin it on the CLI (claude `--session-id`) or ignore
   * it (codex mints its own rollout id, discovered from the transcript).
   */
  sessionId: string;
  /**
   * A per-session, stable, writable directory the engine owns. Adapters
   * that need an isolated config home (codex `CODEX_HOME`) place it here so
   * a later resume can recompute the same path. claude ignores it.
   */
  stateDir: string;
  model: string;
  executionMode: CliExecutionMode;
  /** When set, overrides the permission/sandbox derived from executionMode. */
  cliPermissionMode?: CliPermissionMode | null;
  prompt: string;
  systemPrompt?: string | null;
  /**
   * The vibe MCP bearer token (when the agent has MCP installed), or null.
   * Adapters wire it into their MCP config (claude inline JSON, codex env +
   * `-c` overrides).
   */
  mcpToken?: string | null;
  /** The vibe MCP HTTP endpoint URL (when mcpToken is set). */
  mcpUrl?: string | null;
  /** Rendered vibe MCP config object (claude passes it inline as JSON). */
  mcpConfig?: unknown;
  /** Provider config home (base CLAUDE_CONFIG_DIR / base CODEX_HOME), or null. */
  configDir?: string | null;
};

export type CliResumeArgs = {
  /** The agent's own conversation id pinned/discovered at launch. */
  agentSessionId: string;
  /** Per-session stable state dir (same value passed to buildLaunch). */
  stateDir: string;
  /** Provider config home, or null. */
  configDir?: string | null;
};

/** A file the caller must write to disk before launch (adapter-provided content). */
export type CliLaunchFile = {
  /** Absolute path. */
  path: string;
  content: string;
};

/**
 * Instruction to seed an isolated config home before launch by copying a
 * few files out of the provider's base config dir (codex `auth.json` /
 * `config.toml`). The engine performs the copy (best-effort) so this
 * package stays side-effect free.
 */
export type CliLaunchSeed = {
  /** Base config dir to copy from. */
  baseDir: string;
  /** Session-scoped home dir to copy into (also the launch's CODEX_HOME). */
  homeDir: string;
  /** Basenames to copy (missing ones are skipped). */
  copy: string[];
};

export type CliLaunch = {
  /** Command for `/bin/sh -c` (uses `exec` so the CLI owns the PTY pid). */
  command: string;
  /** Extra env merged onto the host env, or undefined to inherit as-is. */
  env?: Record<string, string>;
  /**
   * The agent's own session/conversation id, when the launch pins one
   * (claude `--session-id`). Null when it's discovered later from the
   * transcript (codex).
   */
  agentSessionId?: string | null;
  /** Copy-seed an isolated config home before launch (codex). */
  seed?: CliLaunchSeed;
  /** Files the caller must write before launching (codex `config.toml`, etc.). */
  files?: CliLaunchFile[];
};

export type TranscriptCoords = {
  /** Agent session id pinned at launch (claude). Null when discovered later. */
  agentSessionId: string | null;
  /** Worktree the CLI runs in — encodes the transcript's project directory. */
  cwd: string;
  /** Per-session config home (codex CODEX_HOME), when one was seeded. */
  stateDir?: string | null;
  /** Provider config home (base CLAUDE_CONFIG_DIR / CODEX_HOME), or null. */
  configDir?: string | null;
};

/**
 * Where a run's transcript lives. Either a concrete file (claude names its
 * JSONL deterministically from the session id) or a directory to watch for
 * the single newest matching rollout (codex gives no filename-pinning flag,
 * so per-session CODEX_HOME isolation leaves exactly one matching file).
 */
export type TranscriptLocator =
  | { kind: "file"; path: string }
  | {
      /** Recursively find the newest `${prefix}*${suffix}` file under `dir`. */
      kind: "newest-in-dir";
      dir: string;
      prefix: string;
      suffix: string;
    };

/** A transcript line the rest of the pipeline understands. */
export type StoredEvent =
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
    };

/**
 * The engine-neutral pieces a single transcript line yields:
 *   - `event`: a timeline event to persist + broadcast (assistant/user).
 *   - `title`: a conversation auto-title to mirror onto conversation issues.
 *   - `status`: a turn-lifecycle signal (running / succeeded).
 *   - `turnText`: text this line contributes to the turn-end issue comment.
 *   - `agentSessionId`: the CLI's own conversation id, once discovered
 *      (codex's rollout id) — the engine persists it for resume.
 * Any subset may be present; a line carrying none returns null from parseLine.
 */
export type ParsedLine = {
  event?: StoredEvent | null;
  title?: string | null;
  status?: CliTurnStatus | null;
  turnText?: string | null;
  agentSessionId?: string | null;
};
