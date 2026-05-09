"use client";

import { Toaster, type ToasterProps } from "sonner";

import { useTheme } from "@/components/layout/theme-provider";

export function ThemedToaster(props: ToasterProps) {
  const { theme } = useTheme();
  return (
    <Toaster
      theme={(theme as ToasterProps["theme"]) ?? "system"}
      richColors
      position="bottom-right"
      {...props}
    />
  );
}
