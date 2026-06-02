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

const USER_MESSAGE_PLACEHOLDER_RE = /\{\{\s*user_message\s*\}\}/;

// Renders an opening agent prompt and guarantees the user's message is never
// silently dropped. Templates that reference {{user_message}} (e.g. the Tech
// Lead's) are rendered as-is. Templates that DON'T — every specialist
// template, and any custom template a user writes without the placeholder —
// would otherwise discard the message, so we append it instead. The label
// mirrors the Tech Lead template's phrasing so the message reads as the goal.
export function buildOpeningAgentPrompt(
  template: string,
  context: PromptContext,
): string {
  const rendered = buildAgentPrompt(template, context);
  const userMessage = context.user_message.trim();
  if (!userMessage || USER_MESSAGE_PLACEHOLDER_RE.test(template)) {
    return rendered;
  }
  const block = `What the user asked you to do:\n${userMessage}`;
  return rendered ? `${rendered}\n\n${block}` : block;
}

// Caps for the injected knowledge-docs index. The rendered system prompt is
// capped at 20 KB on the wire (host-protocol AgentLaunchRequest), so we inject
// only a short reference — titles + ids, never bodies — and bound both the
// count and the character budget. The agent reads the docs it wants via the
// `get_issue_doc` tool.
const MAX_ISSUE_DOCS = 30;
const MAX_ISSUE_DOCS_CHARS = 4_000;

export type IssueDocRef = Pick<DocumentDTO, "id" | "title" | "type"> & {
  content?: string | null;
};

function formatCharCount(n: number): string {
  return n >= 1000 ? `${(n / 1000).toFixed(1)}k` : `${n}`;
}

// Render a compact, deterministic index of an issue's knowledge docs — one
// line per doc (title, type, size, id), bounded by the count/char caps above.
function formatIssueDocsIndex(docs: ReadonlyArray<IssueDocRef>): string {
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

// Build the knowledge-docs section appended to an agent's system prompt so it
// knows which docs are attached to its issue. Returns "" when the issue has no
// docs (nothing to announce — callers should skip injecting it).
export function buildIssueDocsSystemBlock(
  docs: ReadonlyArray<IssueDocRef>,
): string {
  if (docs.length === 0) return "";
  return (
    "Knowledge docs attached to this issue — read the relevant ones with " +
    "the `get_issue_doc` tool before you start:\n" +
    formatIssueDocsIndex(docs)
  );
}

// Caps for the injected team roster. Same rationale as the docs index:
// titles/ids only, never bodies, and a bounded count so a large workspace
// can't blow past the 20 KB system-prompt ceiling.
const MAX_ROSTER_AGENTS = 30;
const MAX_ROSTER_DESC_CHARS = 160;

// The minimal shape buildTeamRosterSystemBlock needs — a structural subset
// of the `agents` row, so an Agent (or AgentDTO) satisfies it directly.
export interface RosterAgent {
  id: string;
  name: string;
  description: string | null;
  executionMode: string;
  mcpAllowedTools: readonly string[];
}

// An agent that can itself dispatch work is the team's orchestrator (Tech
// Lead); everyone else is a specialist. Mirrors the recursion guard in
// `start_issue_agent`.
export function isOrchestratorAgent(tools: readonly string[]): boolean {
  return tools.includes("start_issue_agent");
}

function truncate(text: string, max: number): string {
  const t = text.trim();
  return t.length <= max ? t : `${t.slice(0, max - 1).trimEnd()}…`;
}

// Build the team-roster section appended to every agent's system prompt at
// launch, so each agent knows who its teammates are (name, id, role,
// execution mode, routing-hint description) without hard-coding them. The
// calling agent is annotated "(you)". Returns "" when there are no agents to
// list besides nothing — callers should skip injecting it. Unlike the
// reverted VIBE-331 approach this is an injected block, not a
// `{{agent_roster}}` template placeholder, so there is nothing a template
// author can forget.
export function buildTeamRosterSystemBlock(
  agents: ReadonlyArray<RosterAgent>,
  selfAgentId?: string,
): string {
  if (agents.length === 0) return "";
  const lines = agents.slice(0, MAX_ROSTER_AGENTS).map((a) => {
    const role = isOrchestratorAgent(a.mcpAllowedTools)
      ? "Tech Lead / orchestrator"
      : "specialist";
    const self = a.id === selfAgentId ? " (you)" : "";
    const desc = a.description
      ? ` — ${truncate(a.description, MAX_ROSTER_DESC_CHARS)}`
      : "";
    return `- **${a.name}**${self} \`${a.id}\` — ${role}, mode: ${a.executionMode}${desc}`;
  });
  if (agents.length > MAX_ROSTER_AGENTS) {
    lines.push(
      `- …and ${agents.length - MAX_ROSTER_AGENTS} more (use \`list_agents\` to see all).`,
    );
  }
  return (
    "Your team — the agents configured in this workspace. The Tech Lead " +
    "routes work to specialists with `start_issue_agent`; specialists " +
    "report back with `send_issue_agent_message`:\n" +
    lines.join("\n")
  );
}
