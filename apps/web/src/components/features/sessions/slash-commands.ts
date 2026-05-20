"use client";

import type { AgentMode, AgentModel } from "@/lib/validations/session-schema";

export type SlashCommandContext = {
  setModel: (model: AgentModel) => void;
  setMode: (mode: AgentMode) => void;
  cancel: () => void | Promise<void>;
  resumeInTerminal: (() => void | Promise<void>) | null;
  openContext: () => void;
  openTodos: () => void;
  openModel: () => void;
  openMode: () => void;
  showHelp: () => void;
  isRunning: boolean;
  availableModels: readonly AgentModel[];
};

export type SlashCommandSpec = {
  name: string;
  description: string;
  argumentHint?: string;
  execute: (ctx: SlashCommandContext, arg: string) => void | Promise<void>;
};

const AGENT_MODES: AgentMode[] = ["ask", "plan", "auto-edit"];

export const SLASH_COMMANDS: SlashCommandSpec[] = [
  {
    name: "help",
    description: "Show available commands",
    execute: (ctx) => ctx.showHelp(),
  },
  {
    name: "context",
    description: "Show context window breakdown",
    execute: (ctx) => ctx.openContext(),
  },
  {
    name: "model",
    description: "Switch the agent model",
    argumentHint: "<name>",
    execute: (ctx, arg) => {
      if (!arg) {
        ctx.openModel();
        return;
      }
      const match = ctx.availableModels.find((m) => m === arg);
      if (match) ctx.setModel(match);
      else ctx.openModel();
    },
  },
  {
    name: "mode",
    description: "Switch permission mode",
    argumentHint: "<ask|plan|auto-edit>",
    execute: (ctx, arg) => {
      if (!arg) {
        ctx.openMode();
        return;
      }
      const match = AGENT_MODES.find((m) => m === arg);
      if (match) ctx.setMode(match);
      else ctx.openMode();
    },
  },
  {
    name: "stop",
    description: "Cancel the running turn",
    execute: (ctx) => {
      if (ctx.isRunning) return ctx.cancel();
    },
  },
  {
    name: "todos",
    description: "Open the todo list",
    execute: (ctx) => ctx.openTodos(),
  },
  {
    name: "resume",
    description: "Open this session in the terminal",
    execute: (ctx) => ctx.resumeInTerminal?.(),
  },
];

// A `/<query>` token at the start of a line, followed by no whitespace,
// counts as an active slash trigger. Restricting to start-of-line avoids
// hijacking `/` inside paths like `src/foo` or fractions.
const SLASH_PROBE = /(?:^|\n)\/(\w*)$/;

export type SlashTriggerState = {
  // Index in the draft of the leading `/`. Replacing from here through
  // the cursor produces the committed text.
  start: number;
  query: string;
};

export function detectSlashTrigger(
  value: string,
  cursor: number,
): SlashTriggerState | null {
  const before = value.slice(0, cursor);
  const m = SLASH_PROBE.exec(before);
  if (!m) return null;
  const query = m[1] ?? "";
  const start = before.length - query.length - 1;
  return { start, query };
}

export type ParsedCommand = {
  name: string;
  arg: string;
};

export function parseCommand(draft: string): ParsedCommand | null {
  const trimmed = draft.trim();
  if (!trimmed.startsWith("/")) return null;
  const body = trimmed.slice(1);
  const sp = body.search(/\s/);
  if (sp === -1) return { name: body, arg: "" };
  return { name: body.slice(0, sp), arg: body.slice(sp).trim() };
}

export function findCommand(name: string): SlashCommandSpec | null {
  return SLASH_COMMANDS.find((c) => c.name === name) ?? null;
}

export function filterCommands(query: string): SlashCommandSpec[] {
  const q = query.toLowerCase();
  if (!q) return SLASH_COMMANDS;
  const prefix: SlashCommandSpec[] = [];
  const rest: SlashCommandSpec[] = [];
  for (const c of SLASH_COMMANDS) {
    if (c.name.startsWith(q)) prefix.push(c);
    else if (c.name.includes(q)) rest.push(c);
  }
  return [...prefix, ...rest];
}
