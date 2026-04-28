"use client";

import { Plus, X } from "lucide-react";
import { useCallback, useEffect, useRef } from "react";

import { cn } from "@/lib/utils";

import { GlobalTerminalView } from "./global-terminal-view";
import { useGlobalTerminal } from "./global-terminal-provider";

export function GlobalTerminalPanel() {
  const {
    isOpen,
    close,
    height,
    setHeight,
    tabs,
    activeTabId,
    setActiveTab,
    addTab,
    closeTab,
  } = useGlobalTerminal();

  // Drag-to-resize the top edge. We capture mousemove on the document while a
  // drag is in flight so the cursor doesn't escape the small handle hitbox.
  const draggingRef = useRef(false);

  const onResizeMouseDown = useCallback(
    (e: React.MouseEvent) => {
      e.preventDefault();
      draggingRef.current = true;
      document.body.style.cursor = "row-resize";
      document.body.style.userSelect = "none";

      const onMove = (ev: MouseEvent) => {
        if (!draggingRef.current) return;
        const next = window.innerHeight - ev.clientY;
        setHeight(next);
      };
      const onUp = () => {
        draggingRef.current = false;
        document.body.style.cursor = "";
        document.body.style.userSelect = "";
        document.removeEventListener("mousemove", onMove);
        document.removeEventListener("mouseup", onUp);
      };
      document.addEventListener("mousemove", onMove);
      document.addEventListener("mouseup", onUp);
    },
    [setHeight],
  );

  // Defensive cleanup if the component unmounts mid-drag.
  useEffect(() => {
    return () => {
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
    };
  }, []);

  if (!isOpen) return null;

  const activeTab = tabs.find((t) => t.tabId === activeTabId) ?? null;

  return (
    <div
      className="fixed inset-x-0 bottom-0 z-40 flex flex-col border-t border-border bg-background shadow-2xl"
      style={{ height }}
      role="dialog"
      aria-label="Global terminal"
    >
      {/* Resize handle */}
      <div
        onMouseDown={onResizeMouseDown}
        className="absolute -top-1 left-0 right-0 h-2 cursor-row-resize bg-transparent hover:bg-primary/40"
        aria-hidden
      />

      {/* Tab bar */}
      <div className="flex h-9 shrink-0 items-center gap-1 border-b border-border bg-muted/40 pl-2 pr-1">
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
                    : "border-transparent text-muted-foreground hover:bg-muted hover:text-foreground",
                )}
              >
                <button
                  type="button"
                  onClick={() => setActiveTab(tab.tabId)}
                  className="max-w-[140px] truncate"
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
                  className="rounded-sm p-0.5 text-muted-foreground opacity-60 hover:bg-muted-foreground/10 hover:text-foreground hover:opacity-100"
                  aria-label={`Close ${tab.title}`}
                >
                  <X className="size-3" />
                </button>
              </div>
            );
          })}
          <button
            type="button"
            onClick={() => void addTab()}
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"
            aria-label="New terminal tab"
            title="New terminal tab"
          >
            <Plus className="size-4" />
          </button>
        </div>
        <button
          type="button"
          onClick={close}
          className="ml-2 flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"
          aria-label="Close terminal panel"
          title="Close terminal panel"
        >
          <X className="size-4" />
        </button>
      </div>

      {/* Terminal area — render every active terminal mounted but only show
          the active one. Mounting/unmounting on tab switch would tear down
          the xterm instance and lose scrollback. */}
      <div className="relative flex-1 overflow-hidden bg-[#0b0b0c]">
        {tabs.length === 0 ? (
          <div className="flex h-full items-center justify-center text-xs text-muted-foreground">
            No terminals open. Click + to start a new one.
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
