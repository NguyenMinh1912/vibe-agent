import type { AgentRunChunk } from "@vibe/host-protocol";

/**
 * A single in-process consumer of an agent run's chunks. The web's
 * agent-events stream handler implements one of these per WS
 * subscription.
 */
export type RunSubscriber = {
  emit: (chunk: AgentRunChunk) => void;
  end: (reason?: string) => void;
};

/**
 * Fan-out registry shared by every `RunController`. Keeps the
 * subscriber-Set management, the broadcast loop, and the "emit
 * final chunk then end" pattern in one place so the controller
 * itself stays focused on the run-lifecycle state machine.
 *
 * NOTE: Phase C currently observes a *single* concurrent subscriber
 * per run (the web runner subscribes once on start and once on
 * reconcile, never both). The Set already supports many — but a
 * future multi-viewer feature will still need a per-subscriber
 * `lastEmittedOffset` filter so two subscribers don't double-replay
 * old events. This module is the place that filter will land.
 */
export class RunSubscribers {
  private readonly set = new Set<RunSubscriber>();

  add(sub: RunSubscriber, signal: AbortSignal): () => void {
    this.set.add(sub);
    const onAbort = (): void => {
      this.set.delete(sub);
    };
    signal.addEventListener("abort", onAbort, { once: true });
    return () => {
      signal.removeEventListener("abort", onAbort);
    };
  }

  remove(sub: RunSubscriber): void {
    this.set.delete(sub);
  }

  /** Best-effort broadcast — one throwing subscriber doesn't block others. */
  broadcast(chunk: AgentRunChunk): void {
    for (const s of this.set) {
      try {
        s.emit(chunk);
      } catch {
        // ignore one bad subscriber; others continue
      }
    }
  }

  /**
   * Emit the final chunk to every remaining subscriber, end them, and
   * drop them from the set. Called once from the controller's
   * `finalize`.
   */
  endAll(finalChunk: AgentRunChunk, reason: string): void {
    for (const sub of [...this.set]) {
      try {
        sub.emit(finalChunk);
      } catch {
        // ignore
      }
      try {
        sub.end(reason);
      } catch {
        // ignore
      }
    }
    this.set.clear();
  }
}
