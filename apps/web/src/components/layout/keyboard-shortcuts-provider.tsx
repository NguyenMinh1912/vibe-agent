"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
} from "react";

// A keyboard shortcut declaration. Modifier flags are matched strictly:
// a shortcut declared with `alt: true` will NOT fire on Alt+Shift+T unless
// `shift: true` is also set.
export type KeyboardShortcut = {
  // event.key value, case-insensitive (e.g. "t", "k", "ArrowUp", "Escape").
  key: string;
  alt?: boolean;
  ctrl?: boolean;
  meta?: boolean;
  shift?: boolean;
  // Human-readable description, used by future help/command-palette UI.
  description?: string;
  // Whether to fire when focus is inside an input/textarea/contenteditable.
  // Defaults to true if any of alt/ctrl/meta is set, false for bare keys —
  // since modified keystrokes rarely collide with typing.
  allowInEditable?: boolean;
  handler: (event: KeyboardEvent) => void;
};

type KeyboardShortcutsContextValue = {
  register: (shortcut: KeyboardShortcut) => () => void;
};

const KeyboardShortcutsContext =
  createContext<KeyboardShortcutsContextValue | null>(null);

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target instanceof HTMLInputElement) return true;
  if (target instanceof HTMLTextAreaElement) return true;
  if (target.isContentEditable) return true;
  return false;
}

// On macOS, modifier keys can replace `event.key` with the produced glyph
// (e.g. Alt+T → "†"). Fall back to `event.code` for letter/digit keys so
// shortcuts work regardless of layout or modifier-induced substitution.
function keyMatches(expected: string, event: KeyboardEvent): boolean {
  const want = expected.toLowerCase();
  if (event.key.toLowerCase() === want) return true;
  if (want.length === 1) {
    if (/[a-z]/.test(want)) return event.code === `Key${want.toUpperCase()}`;
    if (/[0-9]/.test(want)) return event.code === `Digit${want}`;
  }
  return false;
}

function shortcutMatches(s: KeyboardShortcut, e: KeyboardEvent): boolean {
  return (
    keyMatches(s.key, e) &&
    Boolean(s.alt) === e.altKey &&
    Boolean(s.ctrl) === e.ctrlKey &&
    Boolean(s.meta) === e.metaKey &&
    Boolean(s.shift) === e.shiftKey
  );
}

function shouldFireInEditable(s: KeyboardShortcut): boolean {
  if (s.allowInEditable !== undefined) return s.allowInEditable;
  return Boolean(s.alt || s.ctrl || s.meta);
}

export function KeyboardShortcutsProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const shortcutsRef = useRef<Set<KeyboardShortcut>>(new Set());

  const register = useCallback((shortcut: KeyboardShortcut) => {
    shortcutsRef.current.add(shortcut);
    return () => {
      shortcutsRef.current.delete(shortcut);
    };
  }, []);

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      const inEditable = isEditableTarget(event.target);
      for (const shortcut of shortcutsRef.current) {
        if (!shortcutMatches(shortcut, event)) continue;
        if (inEditable && !shouldFireInEditable(shortcut)) continue;
        event.preventDefault();
        // Stop propagation so per-element listeners (notably xterm.js,
        // which binds to its hidden textarea) don't also process the key.
        event.stopPropagation();
        shortcut.handler(event);
        return;
      }
    }
    // Capture phase so we run before per-element listeners and can
    // suppress them via stopPropagation.
    window.addEventListener("keydown", onKeyDown, { capture: true });
    return () => {
      window.removeEventListener("keydown", onKeyDown, { capture: true });
    };
  }, []);

  const value = useMemo<KeyboardShortcutsContextValue>(
    () => ({ register }),
    [register],
  );

  return (
    <KeyboardShortcutsContext.Provider value={value}>
      {children}
    </KeyboardShortcutsContext.Provider>
  );
}

// Register a global keyboard shortcut for the lifetime of the calling
// component. The handler can change between renders without tearing the
// listener down, so callers can pass inline closures freely.
export function useKeyboardShortcut(shortcut: KeyboardShortcut): void {
  const ctx = useContext(KeyboardShortcutsContext);
  if (!ctx) {
    throw new Error(
      "useKeyboardShortcut must be used inside a KeyboardShortcutsProvider",
    );
  }

  const handlerRef = useRef(shortcut.handler);
  useEffect(() => {
    handlerRef.current = shortcut.handler;
  }, [shortcut.handler]);

  const { key, alt, ctrl, meta, shift, description, allowInEditable } =
    shortcut;

  useEffect(() => {
    return ctx.register({
      key,
      alt,
      ctrl,
      meta,
      shift,
      description,
      allowInEditable,
      handler: (e) => handlerRef.current(e),
    });
  }, [ctx, key, alt, ctrl, meta, shift, description, allowInEditable]);
}
