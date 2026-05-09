// Pure helpers for building the first message to a headless agent. Shared
// between the API service (which actually fires the message) and the dialog
// preview, so both produce byte-identical strings.

const PLACEHOLDER_RE = /\{\{\s*(\w+)\s*\}\}/g;

export const PROMPT_VARIABLES = [
  "title",
  "description",
  "issue_id",
  "issue_key",
  "user_message",
  "project_id",
  "project_name",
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
