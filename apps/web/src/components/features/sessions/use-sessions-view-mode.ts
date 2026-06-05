"use client";

import { useCallback } from "react";

import { createSharedStore, useStore } from "@/hooks/use-shared-store";
import { readLocalStorage, writeLocalStorage } from "@/lib/local-storage";

export type SessionsViewMode = "list" | "terminal";

export const SESSIONS_VIEW_MODE_KEY = "vibe-agent:sessions-view-mode";
export const DEFAULT_SESSIONS_VIEW_MODE: SessionsViewMode = "list";

export function parseSessionsViewMode(
  value: string | null,
): SessionsViewMode {
  return value === "terminal" ? "terminal" : DEFAULT_SESSIONS_VIEW_MODE;
}

function readStoredMode(): SessionsViewMode {
  return parseSessionsViewMode(readLocalStorage(SESSIONS_VIEW_MODE_KEY));
}

// Shared store so every consumer — the session list in the issue drawer, the
// stream card, and the full issue page — reflects one live value. Toggling the
// mode on any surface updates the others without a remount, and the choice is
// the global default persisted to localStorage.
const modeStore = createSharedStore<SessionsViewMode>({
  serverValue: DEFAULT_SESSIONS_VIEW_MODE,
  init: readStoredMode,
});

export type SessionsViewModeControls = {
  mode: SessionsViewMode;
  setMode: (next: SessionsViewMode) => void;
};

/**
 * Global session view-mode preference (`list` vs `terminal`), persisted to
 * localStorage and shared across every consumer via {@link createSharedStore}.
 */
export function useSessionsViewMode(): SessionsViewModeControls {
  const mode = useStore(modeStore);

  const setMode = useCallback((next: SessionsViewMode) => {
    modeStore.set(next);
    writeLocalStorage(SESSIONS_VIEW_MODE_KEY, next);
  }, []);

  return { mode, setMode };
}
