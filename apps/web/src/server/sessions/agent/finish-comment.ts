export type RunStatus = "succeeded" | "failed" | "cancelled";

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

export function formatAgentFinishComment(args: {
  status: RunStatus;
  exitCode: number | null;
  stderrBuf: string;
  resultText: string | undefined;
  lastAssistantText: string | undefined;
}): string | null {
  const { status, exitCode, stderrBuf, resultText, lastAssistantText } = args;
  const body = (resultText ?? lastAssistantText ?? "").trim();
  if (status === "cancelled") {
    return body ? `Agent run cancelled.\n\n${body}` : "Agent run cancelled.";
  }
  if (status === "failed") {
    const tail = stderrBuf.trim().slice(-500);
    const errBlock = tail ? `\n\n\`\`\`\n${tail}\n\`\`\`` : "";
    const header = `Agent run failed${exitCode != null ? ` (exit code ${exitCode})` : ""}.`;
    return body ? `${header}\n\n${body}${errBlock}` : `${header}${errBlock}`;
  }
  // succeeded — only post if the agent actually produced something.
  return body || null;
}
