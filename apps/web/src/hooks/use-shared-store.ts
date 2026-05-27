"use client";

import { useSyncExternalStore } from "react";

/**
 * A minimal module-level store shared by every consumer, read through
 * `useStore` (backed by `useSyncExternalStore`). Use it when several mounted
 * components must reflect one live value that lives outside React state —
 * e.g. a width two sibling drawers both read, where per-component `useState`
 * would drift apart. The value is initialized lazily on first access so a
 * client-only `init` (reading `localStorage`, `window`, …) is safe.
 */
export type SharedStore<T> = {
  /** Current client value (lazily initialized on first access). */
  get: () => T;
  /** Replace the value and notify subscribers; no-op if unchanged. */
  set: (next: T) => void;
  /** Subscription for `useSyncExternalStore`. */
  subscribe: (listener: () => void) => () => void;
  /** Stable value rendered on the server / during hydration. */
  getServerSnapshot: () => T;
};

export function createSharedStore<T>({
  serverValue,
  init,
}: {
  /** Value used on the server and before the client `init` runs. */
  serverValue: T;
  /**
   * Computes the initial client value lazily on first access (e.g. read
   * `localStorage`). Only runs in the browser; defaults to `serverValue`.
   */
  init?: () => T;
}): SharedStore<T> {
  const listeners = new Set<() => void>();
  let initialized = false;
  let value = serverValue;

  const get = (): T => {
    if (!initialized) {
      initialized = true;
      if (init && typeof window !== "undefined") value = init();
    }
    return value;
  };

  const set = (next: T): void => {
    // get() first so a set() before any read still starts from the
    // initialized client value rather than the server default.
    if (get() === next) return;
    value = next;
    for (const listener of listeners) listener();
  };

  const subscribe = (listener: () => void): (() => void) => {
    get();
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  };

  return { get, set, subscribe, getServerSnapshot: () => serverValue };
}

/** Subscribe a component to a {@link SharedStore}. */
export function useStore<T>(store: SharedStore<T>): T {
  return useSyncExternalStore(
    store.subscribe,
    store.get,
    store.getServerSnapshot,
  );
}
