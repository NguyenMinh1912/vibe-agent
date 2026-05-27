import "server-only";

// Bracketed-paste markers. When the interactive `claude` TUI has bracketed
// paste enabled (it does, like any readline-style input), text wrapped in
// these markers is inserted verbatim — embedded newlines become literal
// newlines in the prompt rather than submitting it early.
const PASTE_START = "\x1b[200~";
const PASTE_END = "\x1b[201~";
// Carriage return submits the current prompt in the TUI.
const SUBMIT = "\r";

/**
 * Formats a follow-up agent prompt for delivery to a cli-runtime session's
 * PTY (the interactive `claude` TUI), then submits it.
 *
 * Single-line prompts are typed as-is. Multi-line prompts are wrapped in
 * bracketed paste so a newline mid-prompt doesn't submit/truncate the turn;
 * the trailing carriage return submits once the whole prompt is in the input.
 */
export function formatCliSubmit(prompt: string): string {
  const text = prompt.replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  if (!text.includes("\n")) {
    return `${text}${SUBMIT}`;
  }
  return `${PASTE_START}${text}${PASTE_END}${SUBMIT}`;
}
