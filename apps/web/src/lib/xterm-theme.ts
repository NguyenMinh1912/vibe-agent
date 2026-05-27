import type { ITheme } from "@xterm/xterm";

const DARK_THEME: ITheme = {
  background: "#0b0b0c",
  foreground: "#cccccc",
  cursor: "#cccccc",
  cursorAccent: "#0b0b0c",
  selectionBackground: "#3a3d41",
  selectionForeground: undefined,
};

// ANSI palette tuned for light backgrounds (based on VS Code's Light+
// theme). Without these, programs emitting colors designed for dark
// terminals (e.g. bright/light foreground colors) render nearly
// invisible on a white background.
const LIGHT_THEME: ITheme = {
  background: "#f5f5f4",
  foreground: "#1e1e1e",
  cursor: "#1e1e1e",
  cursorAccent: "#f5f5f4",
  selectionBackground: "#add6ff",
  selectionForeground: "#1e1e1e",
  black: "#000000",
  red: "#cd3131",
  green: "#00831b",
  yellow: "#8a6d00",
  blue: "#0451a5",
  magenta: "#bc05bc",
  cyan: "#0598bc",
  white: "#555555",
  brightBlack: "#666666",
  brightRed: "#cd3131",
  brightGreen: "#00831b",
  brightYellow: "#8a6d00",
  brightBlue: "#0451a5",
  brightMagenta: "#bc05bc",
  brightCyan: "#0598bc",
  brightWhite: "#3b3b3b",
};

export function getXtermTheme(
  resolvedTheme: "light" | "dark" | undefined,
): ITheme {
  return resolvedTheme === "light" ? LIGHT_THEME : DARK_THEME;
}
