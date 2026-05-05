"use client";

import { ThemeProvider as NextThemesProvider } from "next-themes";
import type { ComponentProps } from "react";

import { THEME_IDS, THEME_VALUE_MAP } from "@/config/themes";

export function ThemeProvider({
  children,
  ...props
}: ComponentProps<typeof NextThemesProvider>) {
  return (
    <NextThemesProvider
      attribute="class"
      defaultTheme="system"
      enableSystem
      disableTransitionOnChange
      themes={THEME_IDS}
      value={THEME_VALUE_MAP}
      {...props}
    >
      {children}
    </NextThemesProvider>
  );
}
