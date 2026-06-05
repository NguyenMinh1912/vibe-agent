import { z } from "zod";

// Mirrors `AgentMode` from the web side. Kept inline here so the
// protocol doesn't need to import web validation schemas.
export const AgentModeSchema = z.enum(["plan", "auto-edit", "ask"]);
export type AgentMode = z.infer<typeof AgentModeSchema>;

// Claude model identifier — opaque to the host. Pinned but not
// exhaustive; the host just forwards it as `--model <value>`.
export const AgentModelSchema = z.string().min(1).max(128);
export type AgentModel = z.infer<typeof AgentModelSchema>;

// Which coding-agent runtime executes the run. "sdk" = headless Claude
// Agent SDK query() loop (default); "cli" = interactive `claude` TUI in
// the session PTY (VIBE-243); "codex" = interactive OpenAI `codex` TUI
// (VIBE-374). New runtimes append here.
export const AgentRuntimeSchema = z.enum(["sdk", "cli", "codex"]);
export type AgentRuntimeId = z.infer<typeof AgentRuntimeSchema>;

export const AgentLaunchRequestSchema = z.object({
  /**
   * Coding-agent runtime the run dispatches to. Optional on the wire so
   * existing callers stay backward-compatible; the runtime registry treats
   * an absent value as "sdk".
   */
  runtime: AgentRuntimeSchema.optional(),
  /** Used in tmux session naming + temp-file paths. Must be uniquely-shaped. */
  sessionId: z.string().min(1).max(128),
  /** Used in the tmux session name for at-a-glance identification in `tmux ls`. */
  issueKey: z
    .string()
    .min(1)
    .max(64)
    .regex(/^[A-Z][A-Z0-9]+-\d+$/),
  /** Absolute path to the worktree the claude CLI runs in. */
  cwd: z.string().min(1),
  /** User prompt — written to a tmp file and read back via `$(cat …)`. */
  prompt: z.string(),
  /**
   * Optional content for `--append-system-prompt`. When non-empty the
   * launcher writes it to a sibling tmp file and passes the flag;
   * null/empty omits the flag entirely.
   */
  systemPrompt: z.string().max(20_000).nullish(),
  model: AgentModelSchema,
  mode: AgentModeSchema,
  /**
   * If set, passed as `--resume <id>` so the spawned `claude` resumes an
   * existing claude session.
   */
  resumeClaudeSessionId: z.string().nullish(),
  /**
   * Per-provider claude config dir. Set on the spawned process via
   * `CLAUDE_CONFIG_DIR=…`. Lets a custom-provider agent keep its auth
   * isolated from the default config.
   */
  claudeConfigDir: z.string().nullish(),
  /**
   * Rendered MCP config to write to the tmp dir as `.mcp.json`. When
   * present the launcher passes
   * `--mcp-config <path> --strict-mcp-config` so only this config loads
   * (any `.mcp.json` checked into the worktree is ignored).
   */
  mcpConfig: z.unknown().nullish(),
  /**
   * Per-session credential overrides for the SDK runtime
   * (VIBE_AGENT_RUNTIME=sdk). Merged on top of the host process's env
   * before `query()` runs — typically `ANTHROPIC_API_KEY`,
   * `CLAUDE_CODE_OAUTH_TOKEN`, `CLAUDE_CODE_USE_BEDROCK` + `AWS_*`,
   * `CLAUDE_CODE_USE_VERTEX` + `ANTHROPIC_VERTEX_*`, or
   * `ANTHROPIC_BASE_URL` + `ANTHROPIC_AUTH_TOKEN` for a gateway.
   *
   * Setting a key to `null` deletes it from the inherited env — useful
   * for the OAuth/API-key footgun (a stray `ANTHROPIC_API_KEY` in the
   * host env silently beats `CLAUDE_CODE_OAUTH_TOKEN`).
   *
   * Ignored by the legacy CLI runner.
   */
  credentialEnv: z.record(z.string(), z.string().nullable()).nullish(),
});
export type AgentLaunchRequest = z.infer<typeof AgentLaunchRequestSchema>;

export const AgentLaunchResponseSchema = z.object({
  /** Synthetic SDK runtime label; see AgentRunResponse comment. */
  processName: z.string(),
  /** Absolute paths the runner needs to tail/poll/cleanup later. */
  ndjsonPath: z.string(),
  errPath: z.string(),
  exitPath: z.string(),
  scriptPath: z.string(),
  promptPath: z.string(),
  mcpConfigPath: z.string(),
  /**
   * Path the launcher writes the system prompt to. Always returned (the
   * path is deterministic from sessionId); the file only exists when
   * the request supplied a non-empty `systemPrompt`. Cleanup tolerates
   * the absent file.
   */
  systemPromptPath: z.string(),
});
export type AgentLaunchResponse = z.infer<typeof AgentLaunchResponseSchema>;
