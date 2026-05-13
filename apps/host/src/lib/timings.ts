/**
 * Named timing constants used across the host. Each value used to be a
 * magic number inline at its callsite; gathering them here makes the
 * tuning surface visible and gives reviewers one place to challenge
 * decisions (e.g. "why 800 ms?") instead of hunting through the tree.
 *
 * Where a constant is exposed as an option, the option still wins —
 * these are defaults, not hard-coded values.
 */

// ---- Agent-link WS client (apps/host/src/agent-client.ts) ----------------

/** Cap on reconnect backoff after repeated failures. */
export const AGENT_LINK_MAX_BACKOFF_MS = 30_000;
/** Initial reconnect delay (also resets here after a successful hello). */
export const AGENT_LINK_INITIAL_BACKOFF_MS = 1_000;
/** How long to wait for the hello frame to flush before terminating. */
export const AGENT_LINK_HELLO_TIMEOUT_MS = 5_000;

// ---- Outbox relay (apps/host/src/outbox/relay.ts) ------------------------

/** Tick interval while the outbox is empty. */
export const OUTBOX_IDLE_TICK_MS = 1_000;
/** Tick interval when last tick still had a full batch. */
export const OUTBOX_BUSY_TICK_MS = 50;
/** Max events per HTTP POST (receiver caps at 500). */
export const OUTBOX_BATCH_SIZE = 100;
/** Per-batch delivery timeout. */
export const OUTBOX_DELIVERY_TIMEOUT_MS = 10_000;

// ---- tmux bootstrap (apps/host/src/tmux.ts) ------------------------------

/**
 * Wait between `new-session` and `pipe-pane` so the spawned CLI has time
 * to render its prompt before tmux starts capturing — otherwise the
 * shell/tool init sequences replay as garbage when the log is tailed.
 */
export const TMUX_BOOTSTRAP_RENDER_WAIT_MS = 800;

// ---- Agent run controller (apps/host/src/agent/run-controller.ts) -------

/** Sentinel-poll interval. */
export const AGENT_RUN_POLL_INTERVAL_MS = 500;
/** Flush window before SIGTERM'ing tail at finalize. */
export const AGENT_RUN_FINALIZE_FLUSH_MS = 200;

// ---- Streaming terminal-output (apps/host/src/streaming/terminal-output) -

/** Retry window before re-spawning tail if it exited too fast. */
export const TERMINAL_TAIL_RETRY_MS = 200;
