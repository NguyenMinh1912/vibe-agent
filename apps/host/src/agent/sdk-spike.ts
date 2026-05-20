/**
 * Phase 0 spike: drive the Claude Agent SDK end-to-end from a single
 * file with no DB, no MCP, and no tmux. Used to verify the install,
 * the auth path, and the shape of SDKMessage events before wiring the
 * real runner.
 *
 * Run with:
 *   pnpm --filter vibe-agent sdk-spike "Summarize this repo"
 *
 * The prompt argument is optional; defaults to a benign read-only ask.
 *
 * Requires either:
 *   - A claude OAuth login (`claude login`) on this machine, or
 *   - ANTHROPIC_API_KEY in the env, or
 *   - One of the provider env combos (CLAUDE_CODE_USE_BEDROCK=1 + AWS
 *     creds, CLAUDE_CODE_USE_VERTEX=1 + GCP ADC, etc.).
 *
 * This file is intentionally a CLI entry point — keep production
 * runner code in sdk-runner.ts.
 */

import { query, type SDKMessage } from "@anthropic-ai/claude-agent-sdk";

import { extractSdkRunMeta, toStoredAgentEvent } from "./sdk-adapter";

async function main(): Promise<void> {
  const prompt =
    process.argv.slice(2).join(" ").trim() ||
    "Read package.json and tell me what this project does in one sentence.";

  const cwd = process.cwd();

  // eslint-disable-next-line no-console
  console.log(`[sdk-spike] prompt: ${JSON.stringify(prompt)}`);
  // eslint-disable-next-line no-console
  console.log(`[sdk-spike] cwd: ${cwd}`);

  const abort = new AbortController();
  const signalHandler = (): void => {
    // eslint-disable-next-line no-console
    console.log("\n[sdk-spike] SIGINT — aborting");
    abort.abort();
  };
  process.once("SIGINT", signalHandler);

  const q = query({
    prompt,
    options: {
      cwd,
      // Match the legacy launcher: keep CLI tool defaults so the agent
      // can Read/Edit/Bash. Without this preset the SDK ships a leaner
      // built-in tool set than the CLI did.
      systemPrompt: { type: "preset", preset: "claude_code" },
      tools: { type: "preset", preset: "claude_code" },
      permissionMode: "bypassPermissions",
      disallowedTools: ["AskUserQuestion"],
      // Skip user-level settings so the spike's behavior is reproducible
      // across machines that may have different ~/.claude/settings.json
      // tweaks. Loads .claude/settings.json in cwd if present.
      settingSources: ["project"],
      abortController: abort,
    },
  });

  let messageCount = 0;
  let claudeSessionId: string | undefined;

  try {
    for await (const msg of q as AsyncIterable<SDKMessage>) {
      messageCount++;
      const meta = extractSdkRunMeta(msg);
      if (meta.claudeSessionId) claudeSessionId = meta.claudeSessionId;

      // eslint-disable-next-line no-console
      console.log(
        `[sdk-spike] #${messageCount} ${msg.type}` +
          ("subtype" in msg && msg.subtype ? ` (${msg.subtype})` : ""),
      );

      // First system/init message — log the auth/provider info so the
      // spike doubles as a "which credentials did the SDK actually
      // pick up?" diagnostic.
      if (msg.type === "system" && msg.subtype === "init") {
        // eslint-disable-next-line no-console
        console.log(
          `[sdk-spike]   model=${msg.model} apiKeySource=${msg.apiKeySource} ` +
            `permissionMode=${msg.permissionMode} ` +
            `tools=[${msg.tools.length}] mcp=[${msg.mcp_servers.length}]`,
        );
      }

      if (msg.type === "assistant" && meta.assistantText) {
        const preview = meta.assistantText.slice(0, 120).replace(/\n/g, " ");
        // eslint-disable-next-line no-console
        console.log(`[sdk-spike]   assistant: ${preview}…`);
      }

      if (msg.type === "result") {
        // eslint-disable-next-line no-console
        console.log(
          `[sdk-spike] result subtype=${msg.subtype} ` +
            `cost=$${msg.total_cost_usd.toFixed(4)} ` +
            `turns=${msg.num_turns} ` +
            `duration_ms=${msg.duration_ms}`,
        );
        if (msg.subtype === "success") {
          // eslint-disable-next-line no-console
          console.log(`[sdk-spike] final: ${msg.result}`);
        }
      }

      // Sanity check: confirm the adapter round-trip works for every
      // message we receive. Returns null for types we don't persist yet
      // (partial-assistant, status, etc.) — that's expected.
      const stored = toStoredAgentEvent(msg);
      if (stored == null && msg.type === "system") {
        // eslint-disable-next-line no-console
        console.log(`[sdk-spike]   (system subtype=${msg.subtype} not stored)`);
      }
    }
  } finally {
    process.off("SIGINT", signalHandler);
  }

  // eslint-disable-next-line no-console
  console.log(
    `[sdk-spike] done — messages=${messageCount} claudeSessionId=${claudeSessionId ?? "(none)"}`,
  );
}

main().catch((err: unknown) => {
  // eslint-disable-next-line no-console
  console.error("[sdk-spike] failed:", err);
  process.exit(1);
});
