// Static descriptors for the curated agent template catalog. Ships in
// code (no DB row); the actual list lives in `./templates.ts`. Templates
// pre-fill the create-agent form — they intentionally carry no
// `aiProviderId` (instance-specific) and only a `modelHint`, since the
// concrete provider + model are resolved against the user's configured
// providers in the form.

import type {
  AgentExecutionMode,
  AgentRuntime,
  CliPermissionMode,
} from "@/lib/validations/agent-schema";

export type AgentTemplateCategory =
  | "engineering"
  | "review"
  | "planning"
  | "testing"
  | "docs"
  | "other";

export type AgentTemplate = {
  // Stable, URL-safe id (e.g. "code-reviewer"). Passed as `?template=`
  // to the create route.
  id: string;
  // Default agent name to pre-fill.
  name: string;
  // Stable role key for the team function this template fills (e.g.
  // "tech-lead", "software-engineer"). Distinct from `id` so the display
  // name can change without breaking the role semantics. Template-only —
  // not persisted on the `agents` row.
  role?: string;
  // Human job title shown as a subtitle on the card (e.g. "Engineering
  // Tech Lead"). Purely cosmetic — the saved agent keeps `name`.
  title?: string;
  // Emoji shown on the card and carried into `agents.icon` on create.
  icon?: string;
  // Short blurb shown on the catalog card.
  description: string;
  category: AgentTemplateCategory;
  // When true, surface this template first.
  featured?: boolean;
  // Pre-filled execution mode.
  executionMode: AgentExecutionMode;
  // Pre-filled runtime. Defaults to "sdk" in the form when omitted.
  runtime?: AgentRuntime;
  // Only meaningful for cli-runtime templates; ignored otherwise.
  cliPermissionMode?: CliPermissionMode | null;
  // Preferred model NAME (not id). Resolved against the chosen
  // provider's models in the form; falls back to the first model when
  // the hint isn't available.
  modelHint?: string;
  // Pre-filled prompt template. Uses the same `{{variable}}`
  // substitution as `agents.promptTemplate`.
  promptTemplate: string;
  // Optional pre-filled system prompt (appended via
  // `--append-system-prompt`).
  systemPromptTemplate?: string;
  // Optional default MCP tool allowlist (installs on create).
  mcpAllowedTools?: string[];
};
