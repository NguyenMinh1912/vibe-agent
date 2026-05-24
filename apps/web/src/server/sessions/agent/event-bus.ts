import "server-only";

import type { AgentEventDTO } from "@/lib/validations/session-schema";
import { createLogger } from "@/server/log";

import type { AgentEventListener, IAgentEventBus } from "./agent.types";

const log = createLogger("agent-bus");

export class AgentEventBus implements IAgentEventBus {
  private readonly listeners = new Map<string, Set<AgentEventListener>>();

  subscribe(sessionId: string, listener: AgentEventListener): () => void {
    let set = this.listeners.get(sessionId);
    if (!set) {
      set = new Set();
      this.listeners.set(sessionId, set);
    }
    set.add(listener);
    return () => {
      const s = this.listeners.get(sessionId);
      if (!s) return;
      s.delete(listener);
      if (s.size === 0) this.listeners.delete(sessionId);
    };
  }

  broadcast(sessionId: string, event: AgentEventDTO): void {
    const set = this.listeners.get(sessionId);
    if (!set) return;
    for (const fn of set) {
      try {
        fn(event);
      } catch (err) {
        // Don't let one bad consumer break the others, but do log —
        // a silently failing WS push was opaque in the old behaviour.
        log.warn("agent-event listener threw", {
          sessionId,
          err: err instanceof Error ? err.message : String(err),
        });
      }
    }
  }
}
