// Pure helpers for building the first message to a headless agent. Shared
// between the API service (which actually fires the message) and the dialog
// preview, so both produce byte-identical strings.

import type { DocumentDTO } from "@/lib/validations/document-schema";

const PLACEHOLDER_RE = /\{\{\s*(\w+)\s*\}\}/g;

export const PROMPT_VARIABLES = [
  "title",
  "description",
  "issue_id",
  "issue_key",
  "user_message",
  "project_id",
  "project_name",
  "agent_id",
  "agent_name",
  "agent_model",
  "agent_execution_mode",
  "issue_docs",
] as const;
export type PromptVariable = (typeof PROMPT_VARIABLES)[number];

export interface PromptContext {
  issue_id: string;
  issue_key: string;
  title: string;
  description: string;
  user_message: string;
  project_id: string;
  project_name: string;
  agent_id: string;
  agent_name: string;
  agent_model: string;
  agent_execution_mode: string;
  // A compact, pre-formatted index of the issue's knowledge docs (titles +
  // ids, not bodies). Build it with `formatIssueDocsForPrompt`.
  issue_docs: string;
}

export function buildAgentPrompt(
  template: string,
  context: PromptContext,
): string {
  const vars: Record<string, string> = { ...context };
  return template
    .trim()
    .replace(PLACEHOLDER_RE, (match, key: string) =>
      Object.prototype.hasOwnProperty.call(vars, key) ? vars[key]! : match,
    );
}

// Caps for the `{{issue_docs}}` index. The rendered system prompt is capped at
// 20 KB on the wire (host-protocol AgentLaunchRequest), so we inject only a
// short reference — titles + ids, never bodies — and bound both the count and
// the character budget. The agent reads the docs it wants via `get_issue_doc`.
const MAX_ISSUE_DOCS = 30;
const MAX_ISSUE_DOCS_CHARS = 4_000;
const NO_ISSUE_DOCS = "(no knowledge docs attached yet)";

export type IssueDocRef = Pick<DocumentDTO, "id" | "title" | "type"> & {
  content?: string | null;
};

function formatCharCount(n: number): string {
  return n >= 1000 ? `${(n / 1000).toFixed(1)}k` : `${n}`;
}

// Render a compact, deterministic index of an issue's knowledge docs for the
// `{{issue_docs}}` placeholder. Returns a sentinel when there are none.
export function formatIssueDocsForPrompt(
  docs: ReadonlyArray<IssueDocRef>,
): string {
  if (docs.length === 0) return NO_ISSUE_DOCS;
  const lines: string[] = [];
  let used = 0;
  let shown = 0;
  for (const doc of docs) {
    if (shown >= MAX_ISSUE_DOCS) break;
    const size = doc.content?.length ?? 0;
    const line = `- "${doc.title}" (${doc.type}, ${formatCharCount(size)} chars) — id: ${doc.id}`;
    if (used + line.length + 1 > MAX_ISSUE_DOCS_CHARS) break;
    lines.push(line);
    used += line.length + 1;
    shown += 1;
  }
  const remaining = docs.length - shown;
  if (remaining > 0) {
    lines.push(`- …and ${remaining} more (use list_issue_docs to see all)`);
  }
  return lines.join("\n");
}
