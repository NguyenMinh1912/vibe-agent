import { extractAssistantText } from "./finish-comment";

export type ParsedEvent = {
  raw: unknown;
  // Side-channel info extracted while parsing; the runner uses this to
  // update session metadata as soon as it's known.
  claudeSessionId?: string;
  assistantText?: string;
  resultText?: string;
};

// Buffers stdout chunks from `claude -p --output-format stream-json` and
// emits one ParsedEvent per NDJSON line. Lines that fail to parse are
// wrapped as `{ type: "raw", text }` so they still surface in the UI.
export class NdjsonStreamParser {
  private buf = "";

  feed(chunk: string): ParsedEvent[] {
    this.buf += chunk;
    const out: ParsedEvent[] = [];
    let nl: number;
    while ((nl = this.buf.indexOf("\n")) !== -1) {
      const line = this.buf.slice(0, nl).trim();
      this.buf = this.buf.slice(nl + 1);
      if (!line) continue;
      out.push(this.parseLine(line));
    }
    return out;
  }

  private parseLine(line: string): ParsedEvent {
    let parsed: unknown;
    try {
      parsed = JSON.parse(line);
    } catch {
      return { raw: { type: "raw", text: line } };
    }
    if (!parsed || typeof parsed !== "object") {
      return { raw: parsed };
    }
    const obj = parsed as { type?: string };
    const event: ParsedEvent = { raw: parsed };
    if (
      obj.type === "system" &&
      typeof (parsed as { session_id?: string }).session_id === "string"
    ) {
      event.claudeSessionId = (parsed as { session_id: string }).session_id;
    } else if (obj.type === "assistant") {
      const text = extractAssistantText(parsed);
      if (text) event.assistantText = text;
    } else if (obj.type === "result") {
      const r = (parsed as { result?: unknown }).result;
      if (typeof r === "string" && r.trim()) event.resultText = r;
    }
    return event;
  }
}
