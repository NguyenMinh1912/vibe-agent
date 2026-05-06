import "server-only";

export interface EventBus<TEvent> {
  subscribe(key: string, listener: (event: TEvent) => void): () => void;
  publish(key: string, event: TEvent): void;
  hasListeners(key: string): boolean;
}

// Generic in-memory pub/sub keyed by an opaque string. Backing map is
// pinned to globalThis under `globalKey` so the custom server (tsx) and
// Next.js module contexts share one instance — publishers (API route /
// agent runner) and subscribers (WS server) otherwise talk to different
// maps and events disappear.
export function createEventBus<TEvent>(globalKey: string): EventBus<TEvent> {
  type Listener = (event: TEvent) => void;

  const g = globalThis as typeof globalThis & Record<string, unknown>;
  let listeners = g[globalKey] as Map<string, Set<Listener>> | undefined;
  if (!listeners) {
    listeners = new Map();
    g[globalKey] = listeners;
  }
  const map = listeners;

  return {
    subscribe(key, listener) {
      let set = map.get(key);
      if (!set) {
        set = new Set();
        map.set(key, set);
      }
      set.add(listener);
      return () => {
        const s = map.get(key);
        if (!s) return;
        s.delete(listener);
        if (s.size === 0) map.delete(key);
      };
    },
    publish(key, event) {
      const set = map.get(key);
      if (!set) return;
      for (const fn of set) {
        try {
          fn(event);
        } catch {
          // swallow listener errors so one bad subscriber can't take
          // the publisher down.
        }
      }
    },
    hasListeners(key) {
      const set = map.get(key);
      return Boolean(set && set.size > 0);
    },
  };
}
