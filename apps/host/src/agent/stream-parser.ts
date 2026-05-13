// Port of apps/web/src/server/sessions/agent/stream-parser.ts. Buffers
// stdout chunks from `claude -p --output-format stream-json` and emits
// one parsed event per NDJSON line. Lines that fail to parse are
// wrapped as `{ type: "raw", text }` so they still surface in the UI.
//
// UTF-8 invariant: every `feed()` call receives a string that is valid
// UTF-8 from the caller's perspective. The current caller spawns
// `tail -f` with `tail.stdout.setEncoding("utf8")`, which routes every
// `data` event through Node's StringDecoder. StringDecoder buffers
// partial multi-byte sequences across event boundaries, so even when a
// multi-byte codepoint lands across two read syscalls we receive the
// fully-decoded character on this side. That means `Buffer.byteLength`
// below always agrees with the byte count `tail -c +N` is tracking, and
// `offset` cannot silently drift on a UTF-8 boundary. If a future
// caller wires the parser to a raw byte stream, set the same encoding
// at the source.

export type ParsedLine = {
  raw: unknown;
  /**
   * Byte offset in the source NDJSON file at the END of the line that
   * produced this event (i.e. position of the next byte to be read).
   * Web persists this so a re-attaching tail can resume from here
   * instead of replaying already-stored events.
   */
  endOffset: number;
};

export class NdjsonStreamParser {
  private buf = "";
  private offset: number;

  constructor(initialOffset = 0) {
    this.offset = initialOffset;
  }

  feed(chunk: string): ParsedLine[] {
    this.buf += chunk;
    const out: ParsedLine[] = [];
    let nl: number;
    while ((nl = this.buf.indexOf("\n")) !== -1) {
      const lineWithNl = this.buf.slice(0, nl + 1);
      this.buf = this.buf.slice(nl + 1);
      // tail's `-c +N` is byte-indexed, so offsets must be in bytes,
      // not JS code units. Buffer.byteLength gives the UTF-8 size.
      this.offset += Buffer.byteLength(lineWithNl, "utf8");
      const trimmed = lineWithNl.slice(0, nl).trim();
      if (!trimmed) continue;
      out.push(parseLine(trimmed, this.offset));
    }
    return out;
  }
}

function parseLine(line: string, endOffset: number): ParsedLine {
  let parsed: unknown;
  try {
    parsed = JSON.parse(line);
  } catch {
    return { raw: { type: "raw", text: line }, endOffset };
  }
  return { raw: parsed, endOffset };
}
