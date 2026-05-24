import "server-only";

import { createLogger } from "@/server/log";

const log = createLogger("event-bus");

export type EventBusListener<TEvent> = (event: TEvent) => void;
export type EventBusWildcardListener<TEvent> = (
  key: string,
  event: TEvent,
) => void;

export interface EventBus<TEvent> {
  subscribe(key: string, listener: EventBusListener<TEvent>): () => void;
  // Wildcard subscription — fires for every event regardless of key. Used
  // by cross-cutting consumers (e.g. the notification listener) that want
  // every emission, not just events for a specific entity.
  subscribeAll(listener: EventBusWildcardListener<TEvent>): () => void;
  publish(key: string, event: TEvent): void;
  hasListeners(key: string): boolean;
}

type State<TEvent> = {
  keyed: Map<string, Set<EventBusListener<TEvent>>>;
  wildcard: Set<EventBusWildcardListener<TEvent>>;
};

// Generic in-memory pub/sub keyed by an opaque string. Backing state is
// pinned to globalThis under `globalKey` so the custom server (tsx) and
// Next.js module contexts share one instance — publishers (API route /
// agent runner) and subscribers (WS server) otherwise talk to different
// maps and events disappear.
export function createEventBus<TEvent>(globalKey: string): EventBus<TEvent> {
  const g = globalThis as typeof globalThis & Record<string, unknown>;
  let state = g[globalKey] as State<TEvent> | undefined;
  if (!state) {
    state = { keyed: new Map(), wildcard: new Set() };
    g[globalKey] = state;
  }
  const { keyed, wildcard } = state;

  return {
    subscribe(key, listener) {
      let set = keyed.get(key);
      if (!set) {
        set = new Set();
        keyed.set(key, set);
      }
      set.add(listener);
      return () => {
        const s = keyed.get(key);
        if (!s) return;
        s.delete(listener);
        if (s.size === 0) keyed.delete(key);
      };
    },
    subscribeAll(listener) {
      wildcard.add(listener);
      return () => {
        wildcard.delete(listener);
      };
    },
    publish(key, event) {
      const set = keyed.get(key);
      if (set) {
        for (const fn of set) {
          try {
            fn(event);
          } catch (err) {
            // Don't let one bad subscriber take the publisher down, but
            // do log it — a silently failing listener was opaque in the
            // old behaviour.
            log.warn("keyed listener threw", {
              bus: globalKey,
              key,
              err: err instanceof Error ? err.message : String(err),
            });
          }
        }
      }
      for (const fn of wildcard) {
        try {
          fn(key, event);
        } catch (err) {
          log.warn("wildcard listener threw", {
            bus: globalKey,
            key,
            err: err instanceof Error ? err.message : String(err),
          });
        }
      }
    },
    hasListeners(key) {
      const set = keyed.get(key);
      return Boolean(set && set.size > 0) || wildcard.size > 0;
    },
  };
}
