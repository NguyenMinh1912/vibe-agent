"use client";

import dynamic from "next/dynamic";
import { useEffect, useMemo, useState } from "react";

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
    <div className="flex h-full items-center justify-center text-xs text-muted-foreground">
      Loading editor…
    </div>
  );
}

export function MonacoFileEditor({ path, value, onChange, readOnly }: Props) {
  const language = useMemo(() => detectLanguage(path), [path]);
  const isDark = useDarkPreference();

  return (
    <MonacoEditor
      height="100%"
      path={path}
      language={language}
      value={value}
      theme={isDark ? "vs-dark" : "vs"}
      onChange={(next) => onChange(next ?? "")}
      options={{
        readOnly,
        minimap: { enabled: false },
        scrollBeyondLastLine: false,
        smoothScrolling: true,
        fontSize: 13,
        tabSize: 2,
        wordWrap: "on",
        automaticLayout: true,
      }}
    />
  );
}

function useDarkPreference(): boolean {
  const [isDark, setIsDark] = useState(() => {
    if (typeof window === "undefined") return true;
    try {
      return window.matchMedia("(prefers-color-scheme: dark)").matches;
    } catch {
      return true;
    }
  });
  useEffect(() => {
    if (typeof window === "undefined") return;
    const mql = window.matchMedia("(prefers-color-scheme: dark)");
    const handler = (event: MediaQueryListEvent) => setIsDark(event.matches);
    mql.addEventListener("change", handler);
    return () => mql.removeEventListener("change", handler);
  }, []);
  return isDark;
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
