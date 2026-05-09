import type { ITheme } from "@xterm/xterm";

const DARK_THEME: ITheme = {
  background: "#0b0b0c",
  foreground: "#cccccc",
  cursor: "#cccccc",
  cursorAccent: "#0b0b0c",
  selectionBackground: "#3a3d41",
  selectionForeground: undefined,
};

const LIGHT_THEME: ITheme = {
  background: "#ffffff",
  foreground: "#1e1e1e",
  cursor: "#1e1e1e",
  cursorAccent: "#ffffff",
  selectionBackground: "#add6ff",
  selectionForeground: "#1e1e1e",
};

export function getXtermTheme(
  resolvedTheme: "light" | "dark" | undefined,
): ITheme {
  return resolvedTheme === "light" ? LIGHT_THEME : DARK_THEME;
}
