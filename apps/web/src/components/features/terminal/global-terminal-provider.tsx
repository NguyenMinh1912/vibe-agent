"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import {
  createGlobalTerminalRequest,
  deleteGlobalTerminalRequest,
  listGlobalTerminalsRequest,
} from "@/lib/api-client";
import type { GlobalTerminalDTO } from "@/lib/validations/global-terminal-schema";

export type GlobalTerminalTab = {
  // Local id for the tab in the UI; stable across re-renders. For tabs
  // already persisted on the server this matches `terminalId`; for in-flight
  // creates we use a temporary id until the server returns.
  tabId: string;
  // The server-side terminal id. Null while the create request is in flight.
  terminalId: string | null;
  title: string;
};

export type GlobalTerminalPosition = "top" | "bottom" | "left" | "right";

type GlobalTerminalContextValue = {
  isOpen: boolean;
  open: () => Promise<void>;
  close: () => void;
  toggle: () => Promise<void>;
  position: GlobalTerminalPosition;
  setPosition: (pos: GlobalTerminalPosition) => void;
  height: number;
  width: number;
  setSize: (px: number) => void;
  tabs: GlobalTerminalTab[];
  activeTabId: string | null;
  setActiveTab: (tabId: string) => void;
  addTab: () => Promise<void>;
  attachTab: (terminal: GlobalTerminalDTO) => void;
  closeTab: (tabId: string) => Promise<void>;
};

const GlobalTerminalContext =
  createContext<GlobalTerminalContextValue | null>(null);

const MIN_HEIGHT = 140;
const DEFAULT_HEIGHT = 300;
const MIN_WIDTH = 240;
const DEFAULT_WIDTH = 480;

const STORAGE_KEY = "vibe.globalTerminal.layout";

const VALID_POSITIONS: readonly GlobalTerminalPosition[] = [
  "top",
  "bottom",
  "left",
  "right",
];

type StoredLayout = {
  position: GlobalTerminalPosition;
  height: number;
  width: number;
};

const DEFAULT_LAYOUT: StoredLayout = {
  position: "bottom",
  height: DEFAULT_HEIGHT,
  width: DEFAULT_WIDTH,
};

// Reads layout from localStorage on first client render. Falls back to the
// default on the server (where `window` is undefined) and on any parse
// failure. Used as a lazy useState initializer so we don't trigger a
// cascading render via setState-in-effect.
function readStoredLayout(): StoredLayout {
  if (typeof window === "undefined") return DEFAULT_LAYOUT;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_LAYOUT;
    const parsed = JSON.parse(raw) as Partial<StoredLayout>;
    return {
      position:
        parsed.position && VALID_POSITIONS.includes(parsed.position)
          ? parsed.position
          : DEFAULT_LAYOUT.position,
      height:
        typeof parsed.height === "number" && Number.isFinite(parsed.height)
          ? Math.max(MIN_HEIGHT, parsed.height)
          : DEFAULT_LAYOUT.height,
      width:
        typeof parsed.width === "number" && Number.isFinite(parsed.width)
          ? Math.max(MIN_WIDTH, parsed.width)
          : DEFAULT_LAYOUT.width,
    };
  } catch {
    return DEFAULT_LAYOUT;
  }
}

function makeTabId(): string {
  return Math.random().toString(36).slice(2, 10);
}

export function GlobalTerminalProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const [isOpen, setIsOpen] = useState(false);
  // Lazy initializers run once and read from localStorage on the client.
  // The panel renders nothing until the user opens it, so any difference
  // between server (default) and client (stored) layout is invisible and
  // can't trigger a hydration warning.
  const [position, setPositionState] = useState<GlobalTerminalPosition>(
    () => readStoredLayout().position,
  );
  const [height, setHeightState] = useState(() => readStoredLayout().height);
  const [width, setWidthState] = useState(() => readStoredLayout().width);
  const [tabs, setTabs] = useState<GlobalTerminalTab[]>([]);
  const [activeTabId, setActiveTabId] = useState<string | null>(null);
  // Resolves with the persisted terminals once the initial list-from-
  // server request has settled, so `open()` can wait for it and avoid
  // creating a duplicate "Terminal 1" when the user clicks the toggle
  // before hydration finishes (the race that produced one orphan row in
  // the DB per app restart).
  const hydrationPromiseRef = useRef<Promise<GlobalTerminalDTO[]> | null>(
    null,
  );

  // Persist layout whenever it changes.
  useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      window.localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({ position, height, width }),
      );
    } catch {
      // ignore quota/security errors
    }
  }, [position, height, width]);

  // On mount, hydrate from the server so that refreshing the page (or
  // opening the app on a different device) restores any terminal tabs the
  // user previously created. Without this, only the React state would track
  // tabs and they would disappear on every reload.
  //
  // We deliberately re-run on every mount (no hydratedRef guard): React
  // Strict Mode in dev double-mounts each effect, and a guard would make
  // the first run cancel itself while the second skips entirely, leaving
  // the UI permanently un-hydrated in dev.
  useEffect(() => {
    let cancelled = false;
    hydrationPromiseRef.current = (async () => {
      try {
        const items = await listGlobalTerminalsRequest();
        if (cancelled || items.length === 0) return items;
        // Merge instead of replace: a tab may have been added between
        // mount and the list response settling (e.g. via attachTab from
        // an issue page), and we don't want to drop it.
        setTabs((prev) => {
          const existing = new Set(
            prev
              .map((t) => t.terminalId)
              .filter((id): id is string => typeof id === "string"),
          );
          const fresh = items
            .filter((t) => !existing.has(t.id))
            .map((t) => ({
              tabId: t.id,
              terminalId: t.id,
              title: t.title,
            }));
          return [...fresh, ...prev];
        });
        setActiveTabId((prev) => prev ?? items[0].id);
        return items;
      } catch {
        // Network/auth errors here aren't fatal — the panel will just start
        // with no tabs, and `open()` will create a fresh one.
        return [];
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const setPosition = useCallback((pos: GlobalTerminalPosition) => {
    setPositionState(pos);
  }, []);

  // Sets the active dimension based on the current position: height for
  // top/bottom docking, width for left/right.
  const setSize = useCallback(
    (px: number) => {
      if (typeof window === "undefined") {
        if (position === "left" || position === "right") {
          setWidthState(Math.max(px, MIN_WIDTH));
        } else {
          setHeightState(Math.max(px, MIN_HEIGHT));
        }
        return;
      }
      if (position === "left" || position === "right") {
        const max = Math.max(MIN_WIDTH, window.innerWidth - 80);
        setWidthState(Math.min(Math.max(px, MIN_WIDTH), max));
      } else {
        const max = Math.max(MIN_HEIGHT, window.innerHeight - 80);
        setHeightState(Math.min(Math.max(px, MIN_HEIGHT), max));
      }
    },
    [position],
  );

  const createTab = useCallback(
    async (title: string): Promise<GlobalTerminalTab> => {
      const tabId = makeTabId();
      const placeholder: GlobalTerminalTab = {
        tabId,
        terminalId: null,
        title,
      };
      setTabs((prev) => [...prev, placeholder]);
      setActiveTabId(tabId);
      try {
        const term = await createGlobalTerminalRequest({ title });
        // Swap the temp tabId for the server id so it's stable across
        // refreshes (the hydrate path keys tabs by terminal id).
        setTabs((prev) =>
          prev.map((t) =>
            t.tabId === tabId
              ? { ...t, tabId: term.id, terminalId: term.id, title: term.title }
              : t,
          ),
        );
        setActiveTabId((prev) => (prev === tabId ? term.id : prev));
        return {
          tabId: term.id,
          terminalId: term.id,
          title: term.title,
        };
      } catch (err) {
        // Drop the failing tab so the user can retry from a clean state.
        setTabs((prev) => prev.filter((t) => t.tabId !== tabId));
        setActiveTabId((prev) => (prev === tabId ? null : prev));
        throw err;
      }
    },
    [],
  );

  const open = useCallback(async () => {
    setIsOpen(true);
    // Wait for the initial hydration request to settle before deciding
    // whether to spawn a fresh tab — otherwise the user's previously
    // persisted terminals are still in flight and `tabs.length === 0`
    // would falsely create another "Terminal 1" each app restart.
    // We check the resolved items directly (rather than React state)
    // since the post-hydration setTabs hasn't been flushed yet when the
    // await resumes.
    const hydrated =
      (await hydrationPromiseRef.current?.catch(() => [] as GlobalTerminalDTO[])) ??
      [];
    if (hydrated.length === 0) {
      await createTab("Terminal 1").catch(() => undefined);
    }
  }, [createTab]);

  const close = useCallback(() => {
    setIsOpen(false);
  }, []);

  const toggle = useCallback(async () => {
    if (isOpen) {
      close();
    } else {
      await open();
    }
  }, [isOpen, open, close]);

  const addTab = useCallback(async () => {
    const nextIndex = tabs.length + 1;
    await createTab(`Terminal ${nextIndex}`).catch(() => undefined);
  }, [tabs.length, createTab]);

  // Add a tab for a terminal that was already created on the server (e.g. via
  // a feature-specific endpoint that needs to set cwd or other fields the
  // public create endpoint doesn't expose). If the terminal already has a tab
  // we just focus it and open the panel.
  const attachTab = useCallback((terminal: GlobalTerminalDTO) => {
    setIsOpen(true);
    setTabs((prev) => {
      if (prev.some((t) => t.terminalId === terminal.id)) return prev;
      return [
        ...prev,
        { tabId: terminal.id, terminalId: terminal.id, title: terminal.title },
      ];
    });
    setActiveTabId(terminal.id);
  }, []);

  const closeTab = useCallback(
    async (tabId: string) => {
      const target = tabs.find((t) => t.tabId === tabId);
      setTabs((prev) => prev.filter((t) => t.tabId !== tabId));
      setActiveTabId((prev) => {
        if (prev !== tabId) return prev;
        const remaining = tabs.filter((t) => t.tabId !== tabId);
        return remaining.length > 0 ? remaining[0].tabId : null;
      });
      if (target?.terminalId) {
        await deleteGlobalTerminalRequest(target.terminalId).catch(
          () => undefined,
        );
      }
    },
    [tabs],
  );

  const value = useMemo<GlobalTerminalContextValue>(
    () => ({
      isOpen,
      open,
      close,
      toggle,
      position,
      setPosition,
      height,
      width,
      setSize,
      tabs,
      activeTabId,
      setActiveTab: setActiveTabId,
      addTab,
      attachTab,
      closeTab,
    }),
    [
      isOpen,
      open,
      close,
      toggle,
      position,
      setPosition,
      height,
      width,
      setSize,
      tabs,
      activeTabId,
      addTab,
      attachTab,
      closeTab,
    ],
  );

  return (
    <GlobalTerminalContext.Provider value={value}>
      {children}
    </GlobalTerminalContext.Provider>
  );
}

export function useGlobalTerminal(): GlobalTerminalContextValue {
  const ctx = useContext(GlobalTerminalContext);
  if (!ctx) {
    throw new Error(
      "useGlobalTerminal must be used inside a GlobalTerminalProvider",
    );
  }
  return ctx;
}
