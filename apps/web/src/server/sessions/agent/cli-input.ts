import "server-only";

// Bracketed-paste markers. When the interactive `claude` TUI has bracketed
// paste enabled (it does, like any readline-style input), text wrapped in
// these markers is inserted verbatim — embedded newlines become literal
// newlines in the prompt rather than submitting it early.
const PASTE_START = "\x1b[200~";
const PASTE_END = "\x1b[201~";
// Carriage return submits the current prompt in the TUI.
export const CLI_SUBMIT = "\r";

export type CliInput = {
  /** The prompt body to type into the input — never includes the submit CR. */
  text: string;
  /** The keystroke that submits the typed prompt (a bare carriage return). */
  submit: string;
};

/**
 * Splits a follow-up agent prompt into the two pieces needed to drive a
 * cli-runtime session's PTY (the interactive `claude` TUI): the prompt body
 * and the submitting carriage return.
 *
 * They are returned SEPARATELY on purpose. The TUI is an Ink/React app; if the
 * body and the `\r` land in the same PTY read it sometimes treats the CR as a
 * literal newline in the prompt buffer instead of a submit — the message sits
 * in the input with a trailing line break, unsent (VIBE-325). The caller must
 * write `text` first, let the TUI settle, then write `submit` as its own write,
 * mimicking a human typing then pressing Enter.
 *
 * Single-line prompts are typed as-is. Multi-line prompts are wrapped in
 * bracketed paste so a newline mid-prompt doesn't submit/truncate the turn.
 */
export function formatCliInput(prompt: string): CliInput {
  const text = prompt.replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  if (!text.includes("\n")) {
    return { text, submit: CLI_SUBMIT };
  }
  return { text: `${PASTE_START}${text}${PASTE_END}`, submit: CLI_SUBMIT };
}
