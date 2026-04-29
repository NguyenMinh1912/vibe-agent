import { extractAssistantText } from "./finish-comment";

export type ParsedEvent = {
  raw: unknown;
  // Byte offset in the source NDJSON file at the END of the line that
  // produced this event (i.e. position of the next byte to be read).
  // The runner persists this so a re-attaching tail can resume from
  // here instead of replaying already-stored events.
  endOffset: number;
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
  private offset: number;

  constructor(initialOffset = 0) {
    this.offset = initialOffset;
  }

  feed(chunk: string): ParsedEvent[] {
    this.buf += chunk;
    const out: ParsedEvent[] = [];
    let nl: number;
    while ((nl = this.buf.indexOf("\n")) !== -1) {
      const lineWithNl = this.buf.slice(0, nl + 1);
      this.buf = this.buf.slice(nl + 1);
      // tail's `-c +N` is byte-indexed, so offsets must be in bytes,
      // not JS code units. Buffer.byteLength gives the UTF-8 size.
      this.offset += Buffer.byteLength(lineWithNl, "utf8");
      const trimmed = lineWithNl.slice(0, nl).trim();
      if (!trimmed) continue;
      out.push(this.parseLine(trimmed, this.offset));
    }
    return out;
  }

  private parseLine(line: string, endOffset: number): ParsedEvent {
    let parsed: unknown;
    try {
      parsed = JSON.parse(line);
    } catch {
      return { raw: { type: "raw", text: line }, endOffset };
    }
    if (!parsed || typeof parsed !== "object") {
      return { raw: parsed, endOffset };
    }
    const obj = parsed as { type?: string };
    const event: ParsedEvent = { raw: parsed, endOffset };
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
