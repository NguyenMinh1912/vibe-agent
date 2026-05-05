"use client";

import { Plus, X } from "lucide-react";
import { useCallback, useEffect, useRef } from "react";
import { toast } from "sonner";

import { GlobalTerminalView } from "@/components/features/terminal/global-terminal-view";
import {
  ApiClientError,
  deleteGlobalTerminalRequest,
  openIssueTerminalRequest,
} from "@/lib/api-client";
import { cn } from "@/lib/utils";

export type EditorTerminalTab = {
  // Stable id used by React. Matches the server `terminalId` once the
  // create request resolves; before that it's a temporary id so the tab
  // can render in a "Starting…" state.
  tabId: string;
  terminalId: string | null;
  title: string;
};

type Props = {
  issueId: string;
  tabs: EditorTerminalTab[];
  activeTabId: string | null;
  onTabsChange: (tabs: EditorTerminalTab[]) => void;
  onActiveTabChange: (tabId: string | null) => void;
  onClose: () => void;
};

function makeTabId(): string {
  return Math.random().toString(36).slice(2, 10);
}

export function EditorTerminalPanel({
  issueId,
  tabs,
  activeTabId,
  onTabsChange,
  onActiveTabChange,
  onClose,
}: Props) {
  // Capture latest props in a ref so async callbacks read fresh values
  // without needing to re-bind on every parent render. Updated after each
  // commit so the in-flight promise resolutions see the current snapshot.
  const stateRef = useRef({
    tabs,
    activeTabId,
    onTabsChange,
    onActiveTabChange,
    onClose,
  });
  useEffect(() => {
    stateRef.current = {
      tabs,
      activeTabId,
      onTabsChange,
      onActiveTabChange,
      onClose,
    };
  });

  const createTab = useCallback(async () => {
    const tabId = makeTabId();
    const placeholder: EditorTerminalTab = {
      tabId,
      terminalId: null,
      title: "Terminal",
    };
    const before = stateRef.current;
    before.onTabsChange([...before.tabs, placeholder]);
    before.onActiveTabChange(tabId);
    try {
      const term = await openIssueTerminalRequest(issueId);
      const current = stateRef.current;
      const swapped = current.tabs.map((t) =>
        t.tabId === tabId
          ? { tabId: term.id, terminalId: term.id, title: term.title }
          : t,
      );
      current.onTabsChange(swapped);
      // Only steal focus to the new tab if the user hadn't switched away
      // while the create request was in flight.
      if (current.activeTabId === tabId) {
        current.onActiveTabChange(term.id);
      }
    } catch (err) {
      const current = stateRef.current;
      const trimmed = current.tabs.filter((t) => t.tabId !== tabId);
      current.onTabsChange(trimmed);
      if (current.activeTabId === tabId) {
        current.onActiveTabChange(
          trimmed.length > 0 ? trimmed[0].tabId : null,
        );
      }
      const message =
        err instanceof ApiClientError ? err.message : "Failed to open terminal";
      toast.error(message);
    }
  }, [issueId]);

  // Auto-create a first terminal the first time the panel mounts with no
  // tabs. Subsequent toggles preserve the existing tabs from parent state.
  const initialisedRef = useRef(false);
  useEffect(() => {
    if (initialisedRef.current) return;
    initialisedRef.current = true;
    if (tabs.length === 0) {
      void createTab();
    }
  }, [createTab, tabs.length]);

  const closeTab = useCallback(async (tabId: string) => {
    const current = stateRef.current;
    const target = current.tabs.find((t) => t.tabId === tabId);
    const remaining = current.tabs.filter((t) => t.tabId !== tabId);
    current.onTabsChange(remaining);
    if (current.activeTabId === tabId) {
      current.onActiveTabChange(
        remaining.length > 0 ? remaining[0].tabId : null,
      );
    }
    if (target?.terminalId) {
      await deleteGlobalTerminalRequest(target.terminalId).catch(
        () => undefined,
      );
    }
    // Closing the last tab hides the panel — matches VSCode behaviour.
    if (remaining.length === 0) {
      current.onClose();
    }
  }, []);

  const activeTab = tabs.find((t) => t.tabId === activeTabId) ?? null;

  return (
    <div className="flex h-full flex-col bg-background">
      <div className="flex h-9 shrink-0 items-center gap-1 border-b border-border bg-surface pl-2 pr-1">
        <span className="mr-2 text-[11px] font-semibold uppercase tracking-wider text-foreground">
          Terminal
        </span>
        <div className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto">
          {tabs.map((tab) => {
            const isActive = tab.tabId === activeTabId;
            return (
              <div
                key={tab.tabId}
                className={cn(
                  "group flex h-7 shrink-0 items-center gap-1 rounded-md border px-2 text-xs transition-colors",
                  isActive
                    ? "border-border bg-background text-foreground"
                    : "border-transparent text-muted-foreground hover:bg-accent hover:text-accent-foreground",
                )}
              >
                <button
                  type="button"
                  onClick={() => onActiveTabChange(tab.tabId)}
                  className="max-w-[160px] truncate"
                  title={tab.title}
                >
                  {tab.title}
                </button>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    void closeTab(tab.tabId);
                  }}
                  className="rounded-sm p-0.5 opacity-60 hover:bg-accent hover:opacity-100"
                  aria-label={`Close ${tab.title}`}
                >
                  <X className="size-3" />
                </button>
              </div>
            );
          })}
          <button
            type="button"
            onClick={() => void createTab()}
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-accent-foreground"
            aria-label="New terminal"
            title="New terminal"
          >
            <Plus className="size-4" />
          </button>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="ml-1 flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-accent-foreground"
          aria-label="Hide terminal panel"
          title="Hide terminal (Ctrl+`)"
        >
          <X className="size-4" />
        </button>
      </div>
      <div className="relative flex-1 overflow-hidden bg-editor-terminal-background">
        {tabs.length === 0 ? (
          <div className="flex h-full items-center justify-center text-xs text-muted-foreground">
            Starting terminal…
          </div>
        ) : (
          tabs.map((tab) => {
            const visible = tab.tabId === activeTab?.tabId;
            return (
              <div
                key={tab.tabId}
                className={cn(
                  "absolute inset-0",
                  visible ? "block" : "hidden",
                )}
              >
                {tab.terminalId ? (
                  <GlobalTerminalView terminalId={tab.terminalId} />
                ) : (
                  <div className="flex h-full items-center justify-center text-xs text-muted-foreground">
                    Starting terminal…
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
