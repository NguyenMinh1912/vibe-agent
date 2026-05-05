"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";

import { THEMES, THEME_IDS, THEME_VALUE_MAP } from "@/config/themes";

const STORAGE_KEY = "theme";
const DEFAULT_THEME = "system";

type Resolved = "light" | "dark";

type ThemeContextValue = {
  theme: string | undefined;
  setTheme: (theme: string) => void;
  resolvedTheme: Resolved | undefined;
  systemTheme: Resolved | undefined;
  themes: string[];
};

const ThemeContext = createContext<ThemeContextValue | null>(null);

const VARIANT_MAP: Record<string, "light" | "dark" | "system"> =
  Object.fromEntries(THEMES.map((t) => [t.id, t.variant]));

const ALL_CLASSES = Array.from(
  new Set(
    Object.values(THEME_VALUE_MAP).flatMap((c) =>
      c.split(" ").filter(Boolean),
    ),
  ),
);

function getSystemPref(): Resolved {
  return window.matchMedia("(prefers-color-scheme: dark)").matches
    ? "dark"
    : "light";
}

function applyTheme(themeId: string, system: Resolved) {
  const root = document.documentElement;
  const resolved = themeId === "system" ? system : themeId;
  const className = THEME_VALUE_MAP[resolved] ?? resolved;

  for (const c of ALL_CLASSES) root.classList.remove(c);
  if (className) {
    for (const c of className.split(" ")) {
      if (c) root.classList.add(c);
    }
  }

  const variant = VARIANT_MAP[resolved] ?? (resolved === "dark" ? "dark" : "light");
  if (variant === "dark" || variant === "light") {
    root.style.colorScheme = variant;
  }
}

// Disable CSS transitions during a theme swap so the swap is instant
// instead of cross-fading every transition-aware element.
function disableTransitions() {
  const style = document.createElement("style");
  style.appendChild(
    document.createTextNode(
      "*,*::before,*::after{-webkit-transition:none!important;transition:none!important}",
    ),
  );
  document.head.appendChild(style);
  return () => {
    void window.getComputedStyle(document.body);
    setTimeout(() => {
      document.head.removeChild(style);
    }, 1);
  };
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [theme, setThemeState] = useState<string | undefined>(() => {
    if (typeof window === "undefined") return undefined;
    try {
      return localStorage.getItem(STORAGE_KEY) ?? DEFAULT_THEME;
    } catch {
      return DEFAULT_THEME;
    }
  });
  const [systemTheme, setSystemTheme] = useState<Resolved | undefined>(() => {
    if (typeof window === "undefined") return undefined;
    return getSystemPref();
  });

  useEffect(() => {
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const handler = () => setSystemTheme(mq.matches ? "dark" : "light");
    handler();
    mq.addEventListener("change", handler);
    return () => mq.removeEventListener("change", handler);
  }, []);

  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key !== STORAGE_KEY) return;
      setThemeState(e.newValue ?? DEFAULT_THEME);
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);

  useEffect(() => {
    if (!theme || !systemTheme) return;
    const restore = disableTransitions();
    applyTheme(theme, systemTheme);
    restore();
  }, [theme, systemTheme]);

  const setTheme = useCallback((next: string) => {
    setThemeState(next);
    try {
      localStorage.setItem(STORAGE_KEY, next);
    } catch {
      // ignore quota / privacy-mode failures
    }
  }, []);

  let resolvedTheme: Resolved | undefined;
  if (theme && systemTheme) {
    const target = theme === "system" ? systemTheme : theme;
    const variant = VARIANT_MAP[target];
    resolvedTheme =
      variant === "dark" || (!variant && target === "dark") ? "dark" : "light";
  }

  return (
    <ThemeContext.Provider
      value={{
        theme,
        setTheme,
        resolvedTheme,
        systemTheme,
        themes: THEME_IDS,
      }}
    >
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme() {
  const ctx = useContext(ThemeContext);
  if (!ctx) {
    return {
      theme: undefined,
      setTheme: () => {},
      resolvedTheme: undefined,
      systemTheme: undefined,
      themes: [] as string[],
    };
  }
  return ctx;
}
