"use client";

import { useCallback, useEffect, useRef } from "react";

import { createSharedStore, useStore } from "@/hooks/use-shared-store";
import { readLocalStorage, writeLocalStorage } from "@/lib/local-storage";

const STORAGE_KEY = "vibe-agent:issue-drawer-width";
const MIN_WIDTH = 360;
const MAX_WIDTH = 1200;
const DEFAULT_WIDTH = 520;
// Keep the drawer from swallowing the whole viewport so the overlay/close
// affordance stays reachable on smaller desktops.
const VIEWPORT_MARGIN = 80;

function maxAllowedWidth(): number {
  if (typeof window === "undefined") return MAX_WIDTH;
  return Math.min(MAX_WIDTH, window.innerWidth - VIEWPORT_MARGIN);
}

function clampWidth(width: number): number {
  const max = Math.max(MIN_WIDTH, maxAllowedWidth());
  return Math.min(Math.max(width, MIN_WIDTH), max);
}

function readStoredWidth(): number {
  const raw = readLocalStorage(STORAGE_KEY);
  if (!raw) return DEFAULT_WIDTH;
  const parsed = Number.parseInt(raw, 10);
  return Number.isNaN(parsed) ? DEFAULT_WIDTH : clampWidth(parsed);
}

// Shared stores so every consumer of `useDrawerWidth` — the issue drawer that
// owns the resize handle plus the session detail drawer that only mirrors the
// width — reflects a single live value. Per-component `useState` read storage
// once at mount and drifted: resizing the issue drawer left an already-mounted
// session drawer on its stale width until it remounted. (VIBE-268)
const widthStore = createSharedStore<number>({
  serverValue: DEFAULT_WIDTH,
  init: readStoredWidth,
});
const resizingStore = createSharedStore<boolean>({ serverValue: false });

export type DrawerWidthControls = {
  /** Current cap to apply as the drawer's `max-width` (in px). */
  width: number;
  /** Whether a drag is in progress (disable pointer events on the body). */
  resizing: boolean;
  /** Attach to the resize handle's `onPointerDown`. */
  startResize: (event: React.PointerEvent) => void;
};

/**
 * Drag-to-resize width for the right-side issue drawer, persisted to
 * localStorage and shared across every consumer via {@link createSharedStore}.
 * The drawer keeps `w-full` and we only drive its `max-width`, so the value
 * still collapses to the viewport on narrow screens.
 */
export function useDrawerWidth(): DrawerWidthControls {
  const width = useStore(widthStore);
  const resizing = useStore(resizingStore);
  const widthRef = useRef(width);
  widthRef.current = width;

  const startResize = useCallback((event: React.PointerEvent) => {
    event.preventDefault();
    resizingStore.set(true);
  }, []);

  useEffect(() => {
    if (!resizing) return;

    const handleMove = (event: PointerEvent) => {
      // Drawer is pinned to the right edge, so its width grows as the pointer
      // moves left: width = viewport width − pointer x.
      const next = clampWidth(window.innerWidth - event.clientX);
      widthRef.current = next;
      widthStore.set(next);
    };
    const stop = () => {
      resizingStore.set(false);
      writeLocalStorage(STORAGE_KEY, String(widthRef.current));
    };

    window.addEventListener("pointermove", handleMove);
    window.addEventListener("pointerup", stop);
    window.addEventListener("pointercancel", stop);
    const prevUserSelect = document.body.style.userSelect;
    const prevCursor = document.body.style.cursor;
    document.body.style.userSelect = "none";
    document.body.style.cursor = "col-resize";

    return () => {
      window.removeEventListener("pointermove", handleMove);
      window.removeEventListener("pointerup", stop);
      window.removeEventListener("pointercancel", stop);
      document.body.style.userSelect = prevUserSelect;
      document.body.style.cursor = prevCursor;
    };
  }, [resizing]);

  return { width, resizing, startResize };
}
