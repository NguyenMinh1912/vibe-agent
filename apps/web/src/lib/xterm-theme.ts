import type { ITheme } from "@xterm/xterm";

const DARK_THEME: ITheme = {
  background: "#0b0b0c",
  foreground: "#cccccc",
  cursor: "#cccccc",
  cursorAccent: "#0b0b0c",
  selectionBackground: "#3a3d41",
  selectionForeground: undefined,
};

// The terminal always uses the dark theme regardless of the UI theme.
// Programs rendered in the terminal (e.g. the Claude CLI TUI) emit colors
// tuned for dark backgrounds, so a light terminal background makes their
// output hard to read. Keeping the terminal dark guarantees readability.
export function getXtermTheme(
  _resolvedTheme: "light" | "dark" | undefined,
): ITheme {
  return DARK_THEME;
}
