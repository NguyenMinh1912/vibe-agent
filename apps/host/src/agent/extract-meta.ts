/**
 * Pull side-channel metadata out of a parsed claude `--output-format
 * stream-json` line. The host runtime tracks the latest values across a
 * run and emits them in the final `run_status` chunk so the web side
 * doesn't need to re-parse the events to format the finish-comment.
 */

export type RunMeta = {
  /** `system.session_id` — the claude CLI's own id, used for `--resume`. */
  claudeSessionId?: string;
  /** Last assistant text seen, fallback for the finish-comment body. */
  assistantText?: string;
  /** Final `result.result` text, the canonical "what the agent produced". */
  resultText?: string;
};

export function extractRunMeta(raw: unknown): RunMeta {
  if (!raw || typeof raw !== "object") return {};
  const obj = raw as { type?: string };
  const meta: RunMeta = {};
  if (
    obj.type === "system" &&
    typeof (raw as { session_id?: string }).session_id === "string"
  ) {
    meta.claudeSessionId = (raw as { session_id: string }).session_id;
  } else if (obj.type === "assistant") {
    const text = extractAssistantText(raw);
    if (text) meta.assistantText = text;
  } else if (obj.type === "result") {
    const r = (raw as { result?: unknown }).result;
    if (typeof r === "string" && r.trim()) meta.resultText = r;
  }
  return meta;
}

export function extractAssistantText(parsed: unknown): string | undefined {
  const message = (parsed as { message?: unknown }).message;
  if (!message || typeof message !== "object") return undefined;
  const content = (message as { content?: unknown }).content;
  if (!Array.isArray(content)) return undefined;
  const parts: string[] = [];
  for (const block of content) {
    if (
      block &&
      typeof block === "object" &&
      (block as { type?: string }).type === "text" &&
      typeof (block as { text?: string }).text === "string"
    ) {
      parts.push((block as { text: string }).text);
    }
  }
  const joined = parts.join("\n").trim();
  return joined || undefined;
}
