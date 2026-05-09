/**
 * In-memory registry of active agent runs. Single instance per host
 * process — the AgentRuntime owns it, and the agent-events streaming
 * handler reads it to look up paths and tmux name when a subscriber
 * connects by sessionId.
 *
 * Phase B keeps this purely in-memory; Phase C swaps it for SQLite-backed
 * lookups against the run_state table so a host restart doesn't lose
 * track of still-running tmux sessions.
 */

export type RunEntry = {
  sessionId: string;
  tmuxName: string;
  ndjsonPath: string;
  errPath: string;
  exitPath: string;
  scriptPath: string;
  promptPath: string;
  mcpConfigPath: string;
  /** Epoch ms — for the listActive endpoint and dev observability. */
  startedAt: number;
  /** Set when cancelAgentRun is invoked; consumed by the exit-status calc. */
  cancelled: boolean;
};

export class RunRegistry {
  private readonly runs = new Map<string, RunEntry>();

  register(entry: RunEntry): void {
    this.runs.set(entry.sessionId, entry);
  }

  get(sessionId: string): RunEntry | undefined {
    return this.runs.get(sessionId);
  }

  has(sessionId: string): boolean {
    return this.runs.has(sessionId);
  }

  list(): RunEntry[] {
    return Array.from(this.runs.values());
  }

  markCancelled(sessionId: string): boolean {
    const entry = this.runs.get(sessionId);
    if (!entry) return false;
    entry.cancelled = true;
    return true;
  }

  remove(sessionId: string): void {
    this.runs.delete(sessionId);
  }
}
