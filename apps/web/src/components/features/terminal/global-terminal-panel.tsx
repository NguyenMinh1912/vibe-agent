"use client";

import {
  PanelBottom,
  PanelLeft,
  PanelRight,
  PanelTop,
  Plus,
  Settings,
  X,
} from "lucide-react";
import { useCallback, useEffect, useRef } from "react";

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";

import { GlobalTerminalView } from "./global-terminal-view";
import {
  type GlobalTerminalPosition,
  useGlobalTerminal,
} from "./global-terminal-provider";
import { TerminalMobileShortcuts } from "./terminal-mobile-shortcuts";

const POSITION_OPTIONS: ReadonlyArray<{
  value: GlobalTerminalPosition;
  label: string;
  icon: typeof PanelBottom;
}> = [
  { value: "bottom", label: "Bottom", icon: PanelBottom },
  { value: "top", label: "Top", icon: PanelTop },
  { value: "left", label: "Left", icon: PanelLeft },
  { value: "right", label: "Right", icon: PanelRight },
];

export function GlobalTerminalPanel() {
  const {
    isOpen,
    close,
    position,
    setPosition,
    height,
    width,
    setSize,
    tabs,
    activeTabId,
    setActiveTab,
    addTab,
    closeTab,
  } = useGlobalTerminal();

  // Drag-to-resize. We capture mousemove on the document while a drag is in
  // flight so the cursor doesn't escape the small handle hitbox.
  const draggingRef = useRef(false);

  const onResizeMouseDown = useCallback(
    (e: React.MouseEvent) => {
      e.preventDefault();
      draggingRef.current = true;
      const isVertical = position === "left" || position === "right";
      document.body.style.cursor = isVertical ? "col-resize" : "row-resize";
      document.body.style.userSelect = "none";

      const onMove = (ev: MouseEvent) => {
        if (!draggingRef.current) return;
        // Convert pointer coordinate into a panel size measured from the
        // docked edge.
        let next: number;
        switch (position) {
          case "bottom":
            next = window.innerHeight - ev.clientY;
            break;
          case "top":
            next = ev.clientY;
            break;
          case "left":
            next = ev.clientX;
            break;
          case "right":
            next = window.innerWidth - ev.clientX;
            break;
        }
        setSize(next);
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
    [position, setSize],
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

  // Layout per docked edge. The container always lays out top-to-bottom
  // (tab bar, then terminal area); only its viewport anchoring + sizing
  // changes with position.
  const containerClass = cn(
    "fixed z-40 flex flex-col bg-background shadow-2xl",
    position === "bottom" && "inset-x-0 bottom-0 border-t border-border",
    position === "top" && "inset-x-0 top-0 border-b border-border",
    position === "left" && "inset-y-0 left-0 border-r border-border",
    position === "right" && "inset-y-0 right-0 border-l border-border",
  );
  const containerStyle: React.CSSProperties =
    position === "left" || position === "right" ? { width } : { height };

  // Resize handle sits on the panel's "inner" edge so dragging it grows or
  // shrinks toward the docked edge.
  const handleClass = cn(
    "absolute bg-transparent hover:bg-primary/40",
    position === "bottom" &&
      "-top-1 left-0 right-0 h-2 cursor-row-resize",
    position === "top" &&
      "-bottom-1 left-0 right-0 h-2 cursor-row-resize",
    position === "left" &&
      "-right-1 top-0 bottom-0 w-2 cursor-col-resize",
    position === "right" &&
      "-left-1 top-0 bottom-0 w-2 cursor-col-resize",
  );

  return (
    <div
      className={containerClass}
      style={containerStyle}
      role="dialog"
      aria-label="Global terminal"
    >
      {/* Resize handle */}
      <div onMouseDown={onResizeMouseDown} className={handleClass} aria-hidden />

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

        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              className="ml-1 flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"
              aria-label="Terminal settings"
              title="Terminal settings"
            >
              <Settings className="size-4" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-48">
            <DropdownMenuLabel>Panel position</DropdownMenuLabel>
            <DropdownMenuSeparator />
            <DropdownMenuRadioGroup
              value={position}
              onValueChange={(v) => setPosition(v as GlobalTerminalPosition)}
            >
              {POSITION_OPTIONS.map(({ value, label, icon: Icon }) => (
                <DropdownMenuRadioItem key={value} value={value}>
                  <Icon className="mr-2 size-4" />
                  {label}
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
          </DropdownMenuContent>
        </DropdownMenu>

        <button
          type="button"
          onClick={close}
          className="ml-1 flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"
          aria-label="Close terminal panel"
          title="Close terminal panel"
        >
          <X className="size-4" />
        </button>
      </div>

      {/* Mobile-only shortcut keys (Esc/Tab/arrows/Ctrl-combos) — soft
          keyboards don't expose these. */}
      <TerminalMobileShortcuts terminalId={activeTab?.terminalId ?? null} />

      {/* Terminal area — render every active terminal mounted but only show
          the active one. Mounting/unmounting on tab switch would tear down
          the xterm instance and lose scrollback. */}
      <div className="relative flex-1 overflow-hidden bg-editor-terminal-background">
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
