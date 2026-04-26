// Pure helpers for building the first message to a headless agent. Shared
// between the API service (which actually fires the message) and the dialog
// preview, so both produce byte-identical strings.

const PLACEHOLDER_RE = /\{\{\s*(\w+)\s*\}\}/g;

export const PROMPT_VARIABLES = ["title", "description"] as const;
export type PromptVariable = (typeof PROMPT_VARIABLES)[number];

function applyVariables(
  template: string,
  vars: Record<string, string>,
): string {
  return template.replace(PLACEHOLDER_RE, (match, key: string) =>
    Object.prototype.hasOwnProperty.call(vars, key) ? vars[key] : match,
  );
}

function templateHasIssueVariables(template: string): boolean {
  PLACEHOLDER_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = PLACEHOLDER_RE.exec(template)) !== null) {
    if ((PROMPT_VARIABLES as readonly string[]).includes(m[1]!)) return true;
  }
  return false;
}

export function buildAgentPrompt(
  template: string,
  title: string,
  description: string | null,
): string {
  const tmpl = template.trim();
  const desc = description ?? "";

  if (templateHasIssueVariables(tmpl)) {
    return applyVariables(tmpl, { title, description: desc });
  }

  // Legacy fallback: no placeholders — append the issue body so existing
  // agents still receive issue context without needing to be edited.
  const body = `# ${title}\n\n${desc}`.trimEnd();
  return tmpl ? `${tmpl}\n\n${body}` : body;
}
