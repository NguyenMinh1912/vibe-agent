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

export type GlobalTerminalTab = {
  // Local id for the tab in the UI; stable across re-renders. For tabs
  // already persisted on the server this matches `terminalId`; for in-flight
  // creates we use a temporary id until the server returns.
  tabId: string;
  // The server-side terminal id. Null while the create request is in flight.
  terminalId: string | null;
  title: string;
};

type GlobalTerminalContextValue = {
  isOpen: boolean;
  open: () => Promise<void>;
  close: () => void;
  toggle: () => Promise<void>;
  height: number;
  setHeight: (px: number) => void;
  tabs: GlobalTerminalTab[];
  activeTabId: string | null;
  setActiveTab: (tabId: string) => void;
  addTab: () => Promise<void>;
  closeTab: (tabId: string) => Promise<void>;
};

const GlobalTerminalContext =
  createContext<GlobalTerminalContextValue | null>(null);

const MIN_HEIGHT = 140;
const DEFAULT_HEIGHT = 300;

function makeTabId(): string {
  return Math.random().toString(36).slice(2, 10);
}

export function GlobalTerminalProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const [isOpen, setIsOpen] = useState(false);
  const [height, setHeightState] = useState(DEFAULT_HEIGHT);
  const [tabs, setTabs] = useState<GlobalTerminalTab[]>([]);
  const [activeTabId, setActiveTabId] = useState<string | null>(null);
  const hydratedRef = useRef(false);

  // On mount, hydrate from the server so that refreshing the page (or
  // opening the app on a different device) restores any terminal tabs the
  // user previously created. Without this, only the React state would track
  // tabs and they would disappear on every reload.
  useEffect(() => {
    if (hydratedRef.current) return;
    hydratedRef.current = true;
    let cancelled = false;
    void (async () => {
      try {
        const items = await listGlobalTerminalsRequest();
        if (cancelled || items.length === 0) return;
        setTabs(
          items.map((t) => ({
            tabId: t.id,
            terminalId: t.id,
            title: t.title,
          })),
        );
        setActiveTabId(items[0].id);
      } catch {
        // Network/auth errors here aren't fatal — the panel will just start
        // with no tabs, and `open()` will create a fresh one.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const setHeight = useCallback((px: number) => {
    if (typeof window === "undefined") {
      setHeightState(px);
      return;
    }
    const max = Math.max(MIN_HEIGHT, window.innerHeight - 80);
    setHeightState(Math.min(Math.max(px, MIN_HEIGHT), max));
  }, []);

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
    if (tabs.length === 0) {
      await createTab("Terminal 1").catch(() => undefined);
    }
  }, [tabs.length, createTab]);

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
      height,
      setHeight,
      tabs,
      activeTabId,
      setActiveTab: setActiveTabId,
      addTab,
      closeTab,
    }),
    [
      isOpen,
      open,
      close,
      toggle,
      height,
      setHeight,
      tabs,
      activeTabId,
      addTab,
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
