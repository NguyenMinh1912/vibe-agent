import {
  query,
  type SDKMessage,
} from "@anthropic-ai/claude-agent-sdk";
import type { CicdAgentStepInput } from "@vibe/host-protocol";

import type { InProcessRunner } from "../../process/types";

import { stepWorkingDir } from "./working-dir";

/**
 * Build the in-process runner for a CI/CD `agent` step. The runner is
 * invoked by ProcessHost's in-process backend with an abort signal and
 * a log-append callback; we drive the Claude Agent SDK's `query()`
 * AsyncIterable, format each SDKMessage as a human-readable log line,
 * and return the exit code.
 *
 * Output format mirrors what a tail consumer of the CI/CD log viewer
 * already shows — plain text, one chunk per SDK message, prefixed with
 * the message kind.
 */
export function createAgentRunner(input: {
  runId: string;
  stepRunId: string;
  worktreePath: string;
  step: CicdAgentStepInput;
}): InProcessRunner {
  const { step, worktreePath } = input;
  const cwd = stepWorkingDir(worktreePath, step.workingDir);

  return async ({ signal, log }) => {
    log(`[agent] starting step "${step.name}"\n`);
    log(`[agent] cwd=${cwd} maxTurns=${step.maxTurns}`);
    if (step.model) log(` model=${step.model}`);
    log("\n");
    log(`[user] ${truncate(step.prompt, 2000)}\n`);

    const abortController = new AbortController();
    const onAbort = () => abortController.abort();
    if (signal.aborted) abortController.abort();
    else signal.addEventListener("abort", onAbort, { once: true });

    let turns = 0;
    let stopReason: string | null = null;
    let resultText: string | null = null;
    let isError = false;
    let errorMessage: string | null = null;

    try {
      const q = query({
        prompt: step.prompt,
        options: {
          cwd,
          model: step.model,
          permissionMode: "bypassPermissions",
          tools: { type: "preset", preset: "claude_code" },
          systemPrompt: step.systemPrompt
            ? {
                type: "preset",
                preset: "claude_code",
                append: step.systemPrompt,
              }
            : { type: "preset", preset: "claude_code" },
          allowedTools: step.tools,
          disallowedTools: step.disallowedTools ?? ["AskUserQuestion"],
          settingSources: ["project"],
          maxTurns: step.maxTurns,
          abortController,
          env: buildEnv(step.env, step.credentialEnv),
        },
      });

      for await (const msg of q as AsyncIterable<SDKMessage>) {
        if (signal.aborted) break;
        const formatted = formatSdkMessage(msg);
        if (formatted) log(formatted);
        const meta = extractMeta(msg);
        if (meta.turns != null) turns = meta.turns;
        if (meta.stopReason != null) stopReason = meta.stopReason;
        if (meta.resultText != null) resultText = meta.resultText;
        if (meta.isError != null) isError = meta.isError;
      }
    } catch (err) {
      errorMessage = err instanceof Error ? `${err.name}: ${err.message}` : String(err);
      log(`\n[agent] error: ${errorMessage}\n`);
    } finally {
      signal.removeEventListener?.("abort", onAbort);
    }

    const output: Record<string, unknown> = {
      turns,
      stopReason,
      isError,
      resultText: resultText ? truncate(resultText, 8000) : null,
    };
    if (errorMessage) output.error = errorMessage;

    if (signal.aborted) {
      log(`\n[agent] cancelled after ${turns} turn(s)\n`);
      return { code: 137, signal: "SIGKILL", output };
    }
    if (errorMessage) {
      return { code: 1, signal: null, output };
    }
    if (isError) {
      log(`\n[agent] finished with error (turns=${turns} stop=${stopReason})\n`);
      return { code: 1, signal: null, output };
    }
    log(
      `\n[agent] finished successfully (turns=${turns} stop=${stopReason ?? "n/a"})\n`,
    );
    if (resultText) log(`[result]\n${resultText}\n`);
    return { code: 0, signal: null, output };
  };
}

// ---- Internals ------------------------------------------------------

function truncate(s: string, max: number): string {
  return s.length > max ? `${s.slice(0, max)}… (truncated ${s.length - max} chars)` : s;
}

function buildEnv(
  stepEnv: Record<string, string> | undefined,
  credentialEnv: Record<string, string | null> | undefined,
): Record<string, string | undefined> | undefined {
  if (!stepEnv && !credentialEnv) return undefined;
  const env: Record<string, string | undefined> = { ...process.env };
  if (stepEnv) for (const [k, v] of Object.entries(stepEnv)) env[k] = v;
  if (credentialEnv) {
    for (const [k, v] of Object.entries(credentialEnv)) {
      if (v === null) delete env[k];
      else env[k] = v;
    }
  }
  return env;
}

function formatSdkMessage(msg: SDKMessage): string | null {
  switch (msg.type) {
    case "system":
      if (msg.subtype === "init") {
        return `[system] init session=${msg.session_id.slice(0, 8)} model=${msg.model} tools=${msg.tools.length}\n`;
      }
      return null;
    case "assistant":
      return formatAssistant(msg.message);
    case "user":
      return formatUserToolResult(msg.message);
    case "result":
      if (msg.subtype === "success") {
        return `[result] success cost=$${msg.total_cost_usd.toFixed(4)} turns=${msg.num_turns}\n`;
      }
      return `[result] ${msg.subtype} is_error=${msg.is_error}\n`;
    default:
      return null;
  }
}

function formatAssistant(message: unknown): string {
  if (!message || typeof message !== "object") return "";
  const content = (message as { content?: unknown }).content;
  if (!Array.isArray(content)) return "";
  const parts: string[] = [];
  for (const block of content) {
    if (!block || typeof block !== "object") continue;
    const type = (block as { type?: string }).type;
    if (type === "text" && typeof (block as { text?: string }).text === "string") {
      parts.push(`[assistant] ${truncate((block as { text: string }).text, 4000)}\n`);
    } else if (type === "tool_use") {
      const name = (block as { name?: string }).name ?? "unknown";
      const inputJson = JSON.stringify((block as { input?: unknown }).input ?? {});
      parts.push(`[tool-use] ${name} ${truncate(inputJson, 800)}\n`);
    }
  }
  return parts.join("");
}

function formatUserToolResult(message: unknown): string {
  if (!message || typeof message !== "object") return "";
  const content = (message as { content?: unknown }).content;
  if (!Array.isArray(content)) return "";
  const parts: string[] = [];
  for (const block of content) {
    if (!block || typeof block !== "object") continue;
    const type = (block as { type?: string }).type;
    if (type === "tool_result") {
      const result = (block as { content?: unknown }).content;
      const text =
        typeof result === "string"
          ? result
          : Array.isArray(result)
            ? result
                .map((r) =>
                  r && typeof r === "object" && (r as { text?: string }).text
                    ? (r as { text: string }).text
                    : "",
                )
                .join("")
            : "";
      parts.push(`[tool-result] ${truncate(text, 2000)}\n`);
    }
  }
  return parts.join("");
}

function extractMeta(msg: SDKMessage): {
  turns?: number;
  stopReason?: string | null;
  resultText?: string | null;
  isError?: boolean;
} {
  if (msg.type === "result") {
    return {
      turns: msg.num_turns,
      stopReason: msg.stop_reason,
      resultText: msg.subtype === "success" ? msg.result : null,
      isError: msg.is_error,
    };
  }
  return {};
}
