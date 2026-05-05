"use client";

import { useTheme } from "next-themes";
import { Toaster, type ToasterProps } from "sonner";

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
