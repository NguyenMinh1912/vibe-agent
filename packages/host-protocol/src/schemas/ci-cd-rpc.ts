import { z } from "zod";

/**
 * RPC surface the host exposes for the CI/CD runtime (web → host over
 * the agent-link WS). All RPCs are fire-then-stream: the response only
 * confirms the host registered the request; lifecycle continues via
 * outbox events shaped by `ci-cd-events.ts`.
 *
 * The discriminated `kind: "script"|"ssh"|"agent"` mirrors the
 * user-facing spec step schema (`apps/web/src/lib/ci-cd/spec-schema.ts`).
 * On the wire we use `kind` (not `type`) so the field doesn't collide
 * with the spec's own `type` if both ever travel together.
 *
 * Adding a new kind: define a `Cicd<Kind>StepInputSchema` that extends
 * `CommonStepInputSchema`, then add it to the union below.
 */

const EnvSchema = z.record(z.string().min(1).max(255), z.string().max(8192));

/**
 * Resolved retry policy for a step. `attempts` is the total number of
 * tries (1 = no retry); `backoffSeconds` is a fixed delay between
 * attempts. Web resolves defaults before sending the RPC so the host
 * sees fully-populated values.
 */
export const CicdRetryPolicySchema = z.object({
  attempts: z.number().int().min(1).max(10),
  backoffSeconds: z.number().int().min(0).max(3600),
});
export type CicdRetryPolicy = z.infer<typeof CicdRetryPolicySchema>;

const StepIdSchema = z
  .string()
  .regex(/^[a-z][a-z0-9_-]{0,63}$/);

/**
 * Fields every CI/CD step input carries. Kind-specific schemas extend
 * this and add their discriminator + payload. Web resolves the
 * workflow DAG (id assignment + implicit-chain dependsOn fill-in)
 * before sending the RPC, so `id` and `dependsOn` are always populated
 * on the wire.
 */
const CommonStepInputSchema = z.object({
  stepRunId: z.string().min(1).max(64),
  index: z.number().int().nonnegative(),
  /** Stable id used for `dependsOn` references. Web fills it in. */
  id: StepIdSchema,
  /**
   * IDs this step waits on. Empty = root node. Web fills in the
   * implicit "previous step" edge for steps that didn't declare any
   * dependency.
   */
  dependsOn: z.array(StepIdSchema).max(50),
  name: z.string().min(1).max(100),
  workingDir: z.string().min(1).max(1024).optional(),
  env: EnvSchema.optional(),
  continueOnError: z.boolean(),
  /** Optional retry policy. Omitted = single attempt. */
  retry: CicdRetryPolicySchema.optional(),
  /**
   * Hard time limit for the whole step including retries. The host's
   * step-lifecycle wrapper aborts the in-flight attempt when exceeded
   * and reports `exitCode=137`.
   */
  timeoutSeconds: z.number().int().min(1).max(86_400).optional(),
});

const ScriptBodySchema = z.string().min(1).max(64_000);

export const CicdScriptStepInputSchema = CommonStepInputSchema.extend({
  kind: z.literal("script"),
  script: ScriptBodySchema,
});
export type CicdScriptStepInput = z.infer<typeof CicdScriptStepInputSchema>;

/**
 * Plaintext credential resolved by web at trigger time. The host never
 * decrypts: it writes the secret to a 0600 tempfile under
 * /tmp/vibe-ci-keys/<runId>/<stepRunId>.{pem|pwd} and wipes it on
 * run finalize. See VIBE-145 plan §9 Q2 for the security note.
 */
export const CicdSshCredentialInputSchema = z.object({
  host: z.string().min(1).max(255),
  port: z.number().int().min(1).max(65535),
  user: z.string().min(1).max(255),
  authType: z.enum(["key", "password"]),
  secret: z.string().min(1),
});
export type CicdSshCredentialInput = z.infer<
  typeof CicdSshCredentialInputSchema
>;

export const CicdSshStepInputSchema = CommonStepInputSchema.extend({
  kind: z.literal("ssh"),
  script: ScriptBodySchema,
  credential: CicdSshCredentialInputSchema,
});
export type CicdSshStepInput = z.infer<typeof CicdSshStepInputSchema>;

/**
 * `agent` step — runs a Claude Agent SDK session in-process inside the
 * host. `prompt` is the initial user message; `maxTurns` caps the
 * tool-use loop; `tools`/`disallowedTools` filter the SDK preset.
 *
 * `credentialEnv` is the same shape `AgentLaunchRequest` accepts —
 * merged onto the host's `process.env` (null deletes a key). Resolved
 * by web at trigger time when secret references land in Phase 3;
 * Phase 1 accepts plain string values only.
 */
const CredentialEnvSchema = z.record(
  z.string().min(1).max(255),
  z.string().max(8192).nullable(),
);

export const CicdAgentStepInputSchema = CommonStepInputSchema.extend({
  kind: z.literal("agent"),
  prompt: z.string().min(1).max(64_000),
  maxTurns: z.number().int().min(1).max(200),
  tools: z.array(z.string().min(1).max(64)).max(50).optional(),
  disallowedTools: z.array(z.string().min(1).max(64)).max(50).optional(),
  model: z.string().min(1).max(64).optional(),
  systemPrompt: z.string().max(8192).optional(),
  credentialEnv: CredentialEnvSchema.optional(),
});
export type CicdAgentStepInput = z.infer<typeof CicdAgentStepInputSchema>;

/**
 * `http` step — issues an outbound HTTP request from the host. Useful
 * for webhooks (Slack notifications, deploy hooks, status pings). The
 * step exits 0 when the response status matches `expectStatus`; non-
 * matches and network errors exit 1.
 */
const HttpMethodSchema = z.enum([
  "GET",
  "POST",
  "PUT",
  "PATCH",
  "DELETE",
  "HEAD",
  "OPTIONS",
]);

const HttpHeadersSchema = z.record(
  z.string().min(1).max(255),
  z.string().max(8192),
);

const HttpExpectStatusSchema = z.union([
  z.number().int().min(100).max(599),
  z.array(z.number().int().min(100).max(599)).min(1).max(20),
]);

export const CicdHttpStepInputSchema = CommonStepInputSchema.extend({
  kind: z.literal("http"),
  method: HttpMethodSchema,
  url: z.string().url().max(2048),
  headers: HttpHeadersSchema.optional(),
  /** Request body, already serialized. Cap mirrors `script` size limit. */
  body: z.string().max(1_048_576).optional(),
  /** Default = 200..299 if omitted. */
  expectStatus: HttpExpectStatusSchema.optional(),
  /**
   * Per-request fetch timeout in seconds. Default 30, hard cap 5 min.
   * Distinct from the base `timeoutSeconds`, which bounds the whole
   * step including retries.
   */
  requestTimeoutSeconds: z.number().int().min(1).max(300).optional(),
});
export type CicdHttpStepInput = z.infer<typeof CicdHttpStepInputSchema>;

/**
 * `condition` step — evaluates the `if` expression and skips the
 * un-taken branch's step ids. The condition step itself always exits
 * 0; it's the branch-skipping side effect that does the work.
 */
export const CicdConditionStepInputSchema = CommonStepInputSchema.extend({
  kind: z.literal("condition"),
  if: z.string().min(1).max(2000),
  /** Step ids kept when `if` evaluates truthy. */
  then: z.array(StepIdSchema).max(50),
  /** Step ids kept when `if` evaluates falsy. */
  else: z.array(StepIdSchema).max(50),
});
export type CicdConditionStepInput = z.infer<
  typeof CicdConditionStepInputSchema
>;

/**
 * `parallel` step — a join node that waits for every child id in
 * `children` to reach a terminal status. Children are sent as
 * regular `CicdStepInput`s in the same `steps` array; the wrapper
 * only carries their ids so the strategy knows what to wait on.
 *
 * Aggregate outcome:
 *   - any child failed (and !continueOnError) → wrapper exit code 1
 *   - any child cancelled → wrapper exit code 137
 *   - all succeeded → 0
 */
export const CicdParallelStepInputSchema = CommonStepInputSchema.extend({
  kind: z.literal("parallel"),
  children: z.array(StepIdSchema).min(1).max(20),
});
export type CicdParallelStepInput = z.infer<
  typeof CicdParallelStepInputSchema
>;

export const CicdStepInputSchema = z.discriminatedUnion("kind", [
  CicdScriptStepInputSchema,
  CicdSshStepInputSchema,
  CicdAgentStepInputSchema,
  CicdHttpStepInputSchema,
  CicdConditionStepInputSchema,
  CicdParallelStepInputSchema,
]);
export type CicdStepInput = z.infer<typeof CicdStepInputSchema>;

// ---- Post steps -----------------------------------------------------

/**
 * Discriminator on a post step that decides whether it fires based on
 * the run's main-phase outcome.
 *   - "always":  always run.
 *   - "success": run only if every main step succeeded.
 *   - "failure": run only if any main step failed (or the run was
 *                cancelled).
 */
export const CicdPostWhenSchema = z.enum(["always", "success", "failure"]);
export type CicdPostWhen = z.infer<typeof CicdPostWhenSchema>;

/**
 * Post steps run sequentially after the main DAG finalises. They use
 * the existing per-kind input schemas (`script`/`ssh`/`agent`/`http`)
 * — condition isn't supported in `post` since there are no downstream
 * gates. `dependsOn` is ignored (post-phase scheduling is index
 * order). The `when` field is added by the post wrapper schema.
 */
const PostExtras = {
  when: CicdPostWhenSchema,
};
export const CicdPostStepInputSchema = z.discriminatedUnion("kind", [
  CicdScriptStepInputSchema.extend(PostExtras),
  CicdSshStepInputSchema.extend(PostExtras),
  CicdAgentStepInputSchema.extend(PostExtras),
  CicdHttpStepInputSchema.extend(PostExtras),
]);
export type CicdPostStepInput = z.infer<typeof CicdPostStepInputSchema>;

// ---- startRun --------------------------------------------------------

export const CicdStartRunRequestSchema = z.object({
  runId: z.string().min(1).max(64),
  repoPath: z.string().min(1),
  workflowName: z.string().min(1).max(255),
  baseBranch: z.string().min(1).max(255),
  steps: z.array(CicdStepInputSchema).min(1).max(50),
  /**
   * Always-run hooks (cleanup, notifications). Sequential, no DAG.
   * Skipped per the per-step `when` based on main-phase outcome.
   * Default `[]` if omitted on the wire.
   */
  postSteps: z.array(CicdPostStepInputSchema).max(20).optional().default([]),
});
export type CicdStartRunRequest = z.infer<typeof CicdStartRunRequestSchema>;

export const CicdStartRunResponseSchema = z.object({
  /**
   * Always `true` once the host has durably registered the run in its
   * SQLite. Re-issuing `startRun` with the same `runId` is a no-op that
   * also returns `accepted: true` (PRIMARY KEY on `run_id` dedupes;
   * see plan §12 risk 2).
   */
  accepted: z.literal(true),
});
export type CicdStartRunResponse = z.infer<typeof CicdStartRunResponseSchema>;

// ---- cancelRun -------------------------------------------------------

export const CicdCancelRunRequestSchema = z.object({
  runId: z.string().min(1).max(64),
});
export type CicdCancelRunRequest = z.infer<typeof CicdCancelRunRequestSchema>;

export const CicdCancelRunResponseSchema = z.object({
  accepted: z.literal(true),
});
export type CicdCancelRunResponse = z.infer<typeof CicdCancelRunResponseSchema>;

// ---- removeWorktree --------------------------------------------------

export const CicdRemoveWorktreeRequestSchema = z.object({
  runId: z.string().min(1).max(64),
  repoPath: z.string().min(1),
  worktreePath: z.string().min(1),
});
export type CicdRemoveWorktreeRequest = z.infer<
  typeof CicdRemoveWorktreeRequestSchema
>;

export const CicdRemoveWorktreeResponseSchema = z.object({
  ok: z.literal(true),
});
export type CicdRemoveWorktreeResponse = z.infer<
  typeof CicdRemoveWorktreeResponseSchema
>;
