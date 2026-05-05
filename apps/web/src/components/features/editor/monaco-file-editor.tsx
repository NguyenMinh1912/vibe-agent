"use client";

import dynamic from "next/dynamic";
import { useMemo } from "react";

import { useTheme } from "@/components/layout/theme-provider";

const MonacoEditor = dynamic(
  () => import("@monaco-editor/react").then((m) => m.default),
  { ssr: false, loading: () => <EditorLoading /> },
);

type Props = {
  path: string;
  value: string;
  onChange: (value: string) => void;
  readOnly?: boolean;
};

function EditorLoading() {
  return (
    <div className="flex h-full items-center justify-center bg-background text-xs text-muted-foreground">
      Loading editor…
    </div>
  );
}

export function MonacoFileEditor({ path, value, onChange, readOnly }: Props) {
  const language = useMemo(() => detectLanguage(path), [path]);
  const { resolvedTheme } = useTheme();
  // Until ThemeProvider hydrates, resolvedTheme is undefined — fall back to
  // dark to match the editor shell's default appearance and avoid a brief
  // flash of the light Monaco theme.
  const monacoTheme = resolvedTheme === "light" ? "vs" : "vs-dark";

  return (
    <MonacoEditor
      height="100%"
      path={path}
      language={language}
      value={value}
      theme={monacoTheme}
      onChange={(next) => onChange(next ?? "")}
      options={{
        readOnly,
        minimap: { enabled: true, scale: 1 },
        scrollBeyondLastLine: false,
        smoothScrolling: true,
        fontSize: 13,
        fontFamily:
          "ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, 'Liberation Mono', 'Courier New', monospace",
        fontLigatures: true,
        tabSize: 2,
        wordWrap: "on",
        automaticLayout: true,
        renderLineHighlight: "all",
        cursorBlinking: "smooth",
        padding: { top: 8, bottom: 8 },
      }}
    />
  );
}

const LANGUAGE_BY_EXT: Record<string, string> = {
  ts: "typescript",
  tsx: "typescript",
  js: "javascript",
  jsx: "javascript",
  mjs: "javascript",
  cjs: "javascript",
  json: "json",
  md: "markdown",
  mdx: "markdown",
  css: "css",
  scss: "scss",
  html: "html",
  htm: "html",
  yaml: "yaml",
  yml: "yaml",
  py: "python",
  rs: "rust",
  go: "go",
  java: "java",
  c: "c",
  h: "c",
  cpp: "cpp",
  hpp: "cpp",
  rb: "ruby",
  php: "php",
  sh: "shell",
  bash: "shell",
  zsh: "shell",
  sql: "sql",
  toml: "ini",
  ini: "ini",
  xml: "xml",
  svg: "xml",
  dockerfile: "dockerfile",
};

function detectLanguage(path: string): string {
  const lower = path.toLowerCase();
  const base = lower.split("/").pop() ?? lower;
  if (base === "dockerfile") return "dockerfile";
  const ext = base.includes(".") ? base.split(".").pop() ?? "" : "";
  return LANGUAGE_BY_EXT[ext] ?? "plaintext";
}
