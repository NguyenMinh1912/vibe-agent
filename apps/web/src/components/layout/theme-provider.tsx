"use client";

import {
  ThemeProvider as NextThemesProvider,
  useTheme as useNextTheme,
} from "next-themes";
import type { ReactNode } from "react";

import { THEME_IDS, THEME_VALUE_MAP, THEMES } from "@/config/themes";

const VARIANT_MAP: Record<string, "light" | "dark"> = Object.fromEntries(
  THEMES.filter((t) => t.variant !== "system").map((t) => [
    t.id,
    t.variant as "light" | "dark",
  ]),
);

export function ThemeProvider({ children }: { children: ReactNode }) {
  return (
    <NextThemesProvider
      attribute="class"
      defaultTheme="system"
      enableSystem
      enableColorScheme={false}
      disableTransitionOnChange
      themes={THEME_IDS}
      value={THEME_VALUE_MAP}
      storageKey="theme"
      scriptProps={{ type: "application/json" }}
    >
      {children}
    </NextThemesProvider>
  );
}

export function useTheme() {
  const { theme, setTheme, resolvedTheme, systemTheme, themes } =
    useNextTheme();

  const resolvedVariant: "light" | "dark" | undefined = resolvedTheme
    ? (VARIANT_MAP[resolvedTheme] ??
      (resolvedTheme === "dark" ? "dark" : "light"))
    : undefined;

  const systemVariant: "light" | "dark" | undefined =
    systemTheme === "dark" || systemTheme === "light" ? systemTheme : undefined;

  return {
    theme,
    setTheme,
    resolvedTheme: resolvedVariant,
    systemTheme: systemVariant,
    themes,
  };
}
