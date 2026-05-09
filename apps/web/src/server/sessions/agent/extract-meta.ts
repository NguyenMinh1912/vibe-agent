import { extractAssistantText } from "./finish-comment";

export type RunMeta = {
  /** `system.session_id` — the claude CLI's own session ID, used for `--resume`. */
  claudeSessionId?: string;
  /** Last assistant text seen, used for the finish comment fallback. */
  assistantText?: string;
  /** Final `result.result` text, the canonical "what the agent produced". */
  resultText?: string;
};

/**
 * Pull the side-channel metadata out of a parsed claude `--output-format
 * stream-json` line. Used by the runner to update session metadata as
 * soon as it's known and to feed the finish-comment formatter at exit.
 *
 * Pre-port this lived inside the parser; with the parser moved to apps/
 * host, the wire chunks only carry `raw` and the extraction happens
 * here on the web side.
 */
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
