"use client";

import { useCallback } from "react";

import { createSharedStore, useStore } from "@/hooks/use-shared-store";
import { readLocalStorage, writeLocalStorage } from "@/lib/local-storage";

export type IssueCardTab = "details" | "comments" | "sessions";

export const ISSUE_CARD_TAB_KEY = "vibe-agent:issue-card-tab";
export const DEFAULT_ISSUE_CARD_TAB: IssueCardTab = "details";

export function parseIssueCardTab(value: string | null): IssueCardTab {
  return value === "comments" || value === "sessions"
    ? value
    : DEFAULT_ISSUE_CARD_TAB;
}

function readStoredTab(): IssueCardTab {
  return parseIssueCardTab(readLocalStorage(ISSUE_CARD_TAB_KEY));
}

// Shared store so the page-level "default tab" toggle and every open stream
// card reflect one live value. The toggle changes which tab newly opened cards
// start on; the choice is persisted to localStorage as the global default.
const tabStore = createSharedStore<IssueCardTab>({
  serverValue: DEFAULT_ISSUE_CARD_TAB,
  init: readStoredTab,
});

export type IssueCardTabControls = {
  defaultTab: IssueCardTab;
  setDefaultTab: (next: IssueCardTab) => void;
};

/**
 * Global default-tab preference for stream issue cards
 * (`details` / `comments` / `sessions`), persisted to localStorage and shared
 * across consumers via {@link createSharedStore}. Each card seeds its own
 * active tab from this value, then switches independently.
 */
export function useIssueCardTab(): IssueCardTabControls {
  const defaultTab = useStore(tabStore);

  const setDefaultTab = useCallback((next: IssueCardTab) => {
    tabStore.set(next);
    writeLocalStorage(ISSUE_CARD_TAB_KEY, next);
  }, []);

  return { defaultTab, setDefaultTab };
}
