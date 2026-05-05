"use client";

import { useGlobalTerminal } from "@/components/features/terminal/global-terminal-provider";

import { useKeyboardShortcut } from "./keyboard-shortcuts-provider";

// Registers application-wide keyboard shortcuts. Add a new shortcut by
// dropping another `useKeyboardShortcut(...)` call below — the registry
// handles modifier matching, focus-target rules, and cleanup.
//
// Feature-local shortcuts (only meaningful inside one screen) should
// instead call `useKeyboardShortcut` from the feature component itself.
export function GlobalShortcuts() {
  const { toggle: toggleTerminal } = useGlobalTerminal();

  useKeyboardShortcut({
    key: "t",
    alt: true,
    description: "Toggle terminal",
    handler: () => {
      void toggleTerminal();
    },
  });

  return null;
}
