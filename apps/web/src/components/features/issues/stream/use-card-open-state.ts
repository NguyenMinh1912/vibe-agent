"use client";

import { useCallback, useState } from "react";

import type { StreamColumns } from "./stream-columns-toggle";

const STORAGE_PREFIX = "vibe-agent:stream-card-open:";

function storageKey(projectId: string) {
  return `${STORAGE_PREFIX}${projectId}`;
}

function readMap(projectId: string): Record<string, boolean> {
  if (typeof window === "undefined") return {};
  try {
    const raw = window.sessionStorage.getItem(storageKey(projectId));
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return parsed as Record<string, boolean>;
    }
  } catch {
    // Ignore JSON / storage failures (private mode, quota).
  }
  return {};
}

function writeMap(projectId: string, value: Record<string, boolean>) {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.setItem(storageKey(projectId), JSON.stringify(value));
  } catch {
    // Ignore storage failures.
  }
}

export function useCardOpenState(projectId: string, _columns: StreamColumns) {
  // Lazy initializer — sessionStorage read happens once on mount and only
  // on the client (the parent component is `"use client"`). The hook
  // assumes projectId is stable per page navigation, which it is on the
  // project + circle pages where StreamView mounts.
  const [overrides, setOverrides] = useState<Record<string, boolean>>(() =>
    readMap(projectId),
  );

  // All cards open by default across every density — only the user's
  // explicit collapse persists in `overrides` (VIBE-288).
  const isOpen = useCallback(
    (issueId: string): boolean => {
      const override = overrides[issueId];
      if (override !== undefined) return override;
      return true;
    },
    [overrides],
  );

  const toggle = useCallback(
    (issueId: string) => {
      setOverrides((prev) => {
        const currentlyOpen = prev[issueId] !== undefined ? prev[issueId] : true;
        const next = { ...prev, [issueId]: !currentlyOpen };
        writeMap(projectId, next);
        return next;
      });
    },
    [projectId],
  );

  return { isOpen, toggle };
}
