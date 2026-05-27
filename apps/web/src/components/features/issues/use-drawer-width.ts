"use client";

import { useCallback, useEffect, useRef, useSyncExternalStore } from "react";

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
  if (typeof window === "undefined") return DEFAULT_WIDTH;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_WIDTH;
    const parsed = Number.parseInt(raw, 10);
    if (Number.isNaN(parsed)) return DEFAULT_WIDTH;
    return clampWidth(parsed);
  } catch {
    return DEFAULT_WIDTH;
  }
}

function persistWidth(width: number) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(STORAGE_KEY, String(width));
  } catch {
    // Ignore storage failures (private mode, quota, etc.)
  }
}

// Shared module-level store so every consumer of `useDrawerWidth` (the issue
// drawer that owns the resize handle, plus the session detail drawer that
// only mirrors the width) reflects a single live value. Without this each
// `useState` instance read storage once at mount and drifted: resizing the
// issue drawer left an already-mounted session drawer on its stale width
// until it remounted. (VIBE-268)
const listeners = new Set<() => void>();
let currentWidth: number | null = null;
let currentResizing = false;

function ensureWidthInitialized() {
  if (currentWidth === null) currentWidth = readStoredWidth();
}

function emit() {
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  ensureWidthInitialized();
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function getWidthSnapshot(): number {
  ensureWidthInitialized();
  return currentWidth ?? DEFAULT_WIDTH;
}

function getResizingSnapshot(): boolean {
  return currentResizing;
}

function getServerWidthSnapshot(): number {
  return DEFAULT_WIDTH;
}

function getServerResizingSnapshot(): boolean {
  return false;
}

function setWidth(width: number) {
  if (currentWidth === width) return;
  currentWidth = width;
  emit();
}

function setResizing(resizing: boolean) {
  if (currentResizing === resizing) return;
  currentResizing = resizing;
  emit();
}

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
 * localStorage and shared across every consumer via a module-level store.
 * The drawer keeps `w-full` and we only drive its `max-width`, so the value
 * still collapses to the viewport on narrow screens.
 */
export function useDrawerWidth(): DrawerWidthControls {
  const width = useSyncExternalStore(
    subscribe,
    getWidthSnapshot,
    getServerWidthSnapshot,
  );
  const resizing = useSyncExternalStore(
    subscribe,
    getResizingSnapshot,
    getServerResizingSnapshot,
  );
  const widthRef = useRef(width);
  widthRef.current = width;

  const startResize = useCallback((event: React.PointerEvent) => {
    event.preventDefault();
    setResizing(true);
  }, []);

  useEffect(() => {
    if (!resizing) return;

    const handleMove = (event: PointerEvent) => {
      // Drawer is pinned to the right edge, so its width grows as the pointer
      // moves left: width = viewport width − pointer x.
      const next = clampWidth(window.innerWidth - event.clientX);
      widthRef.current = next;
      setWidth(next);
    };
    const stop = () => {
      setResizing(false);
      persistWidth(widthRef.current);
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
