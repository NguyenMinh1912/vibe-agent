import { z } from "zod";

const StepNameSchema = z.string().trim().min(1).max(100);
const ScriptSchema = z.string().min(1).max(64_000);
const WorkingDirSchema = z.string().trim().min(1).max(1024);
const BranchSchema = z.string().trim().min(1).max(255);
const EnvSchema = z.record(z.string().min(1).max(255), z.string().max(8192));

const RetryPolicySchema = z.object({
  attempts: z.number().int().min(1).max(10).default(1),
  backoffSeconds: z.number().int().min(0).max(3600).default(0),
});

const StepIdSchema = z
  .string()
  .trim()
  .regex(
    /^[a-z][a-z0-9_-]{0,63}$/,
    "step id must start with a lowercase letter and contain only lowercase letters, digits, '-', '_' (max 64 chars)",
  );

const BaseStepSchema = z.object({
  name: StepNameSchema,
  /**
   * Explicit step id. Used in `dependsOn` references on later steps.
   * Optional — when omitted, the validator assigns `step-<index>` so
   * `dependsOn` always has a stable id to reference. Within a workflow,
   * ids must be unique.
   */
  id: StepIdSchema.optional(),
  /**
   * IDs this step waits on before running. When omitted, the step
   * implicitly depends on the *previous* step in the array (preserving
   * existing sequential semantics for workflows that don't opt into
   * the DAG). Pass `[]` explicitly to declare a parallel root.
   */
  dependsOn: z.array(StepIdSchema).max(50).optional(),
  workingDir: WorkingDirSchema.optional(),
  env: EnvSchema.optional(),
  continueOnError: z.boolean().optional().default(false),
  /**
   * Retry policy for transient failures. `attempts` is the total number
   * of tries (1 = no retry). `backoffSeconds` is a fixed delay between
   * attempts; we keep it simple here and avoid exponential backoff to
   * leave that decision to the script.
   */
  retry: RetryPolicySchema.optional(),
  /**
   * Hard time limit for the whole step including retries. If exceeded,
   * the step is aborted and treated as a failure. Default unlimited.
   * Cap mirrors the spec-level cap on long-running runs (24h).
   */
  timeoutSeconds: z.number().int().min(1).max(86_400).optional(),
});

export const ScriptStepSchema = BaseStepSchema.extend({
  type: z.literal("script"),
  script: ScriptSchema,
});
export type ScriptStep = z.infer<typeof ScriptStepSchema>;

export const SshStepSchema = BaseStepSchema.extend({
  type: z.literal("ssh"),
  // Credential is referenced by name within the project. The server
  // resolves to an id at run time; rename is blocked while referenced.
  credential: z.string().trim().min(1).max(100),
  script: ScriptSchema,
});
export type SshStep = z.infer<typeof SshStepSchema>;

/**
 * `agent` step — runs a Claude Agent SDK session inside the host as the
 * step body. Output streams to the same logfile a `script` step would
 * write to, so the existing SSE log viewer works unchanged.
 *
 * `tools` / `disallowedTools` filter the SDK's `claude_code` preset.
 * `credentialEnv` overrides env vars seen by the SDK (null deletes a
 * key), useful for routing through a non-default Anthropic backend.
 *
 * Phase 1 ships this as YAML-only; a form-view authoring affordance
 * lands in Phase 3 (see VIBE-213 Plan §3.2).
 */
export const AgentStepSchema = BaseStepSchema.extend({
  type: z.literal("agent"),
  prompt: z.string().min(1).max(64_000),
  maxTurns: z.number().int().min(1).max(200).optional().default(20),
  tools: z.array(z.string().trim().min(1).max(64)).max(50).optional(),
  disallowedTools: z.array(z.string().trim().min(1).max(64)).max(50).optional(),
  model: z.string().trim().min(1).max(64).optional(),
  systemPrompt: z.string().max(8192).optional(),
  credentialEnv: z
    .record(z.string().min(1).max(255), z.string().max(8192).nullable())
    .optional(),
});
export type AgentStep = z.infer<typeof AgentStepSchema>;

/**
 * `http` step — issues an outbound HTTP request from the host. Use
 * cases: Slack/Discord webhooks, deploy notifications, ping external
 * status APIs. Exits 0 when the response status matches `expectStatus`
 * (defaults to 2xx); else exits 1.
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
  z.string().trim().min(1).max(255),
  z.string().max(8192),
);

const HttpExpectStatusSchema = z.union([
  z.number().int().min(100).max(599),
  z.array(z.number().int().min(100).max(599)).min(1).max(20),
]);

export const HttpStepSchema = BaseStepSchema.extend({
  type: z.literal("http"),
  method: HttpMethodSchema,
  url: z.string().url().max(2048),
  headers: HttpHeadersSchema.optional(),
  body: z.string().max(1_048_576).optional(),
  expectStatus: HttpExpectStatusSchema.optional(),
  /**
   * Per-request timeout for the HTTP fetch (default 30s, cap 5 min).
   * Distinct from the base `timeoutSeconds`, which bounds the whole
   * step including retries.
   */
  requestTimeoutSeconds: z
    .number()
    .int()
    .min(1)
    .max(300)
    .optional()
    .default(30),
});
export type HttpStep = z.infer<typeof HttpStepSchema>;

/**
 * `condition` step — evaluates `if` and skips the un-taken branch's
 * steps. The DAG resolver auto-adds this step's id as a `dependsOn`
 * edge to every step listed in `then` / `else` so they wait for the
 * condition decision before running.
 *
 * Phase 2 eval context: `env.<VAR>`, `steps.<id>.exitCode`,
 * `steps.<id>.status`. Step `output.*` access is a follow-up that
 * requires persisting output_json on the host's `cicd_step_state`.
 *
 * Expression grammar — see `apps/host/src/ci-cd/steps/condition-eval.ts`.
 */
const ConditionStepIdListSchema = z
  .array(z.string().trim().min(1).max(64))
  .max(50);

export const ConditionStepSchema = BaseStepSchema.extend({
  type: z.literal("condition"),
  if: z.string().min(1).max(2000),
  then: ConditionStepIdListSchema.optional().default([]),
  else: ConditionStepIdListSchema.optional().default([]),
});
export type ConditionStep = z.infer<typeof ConditionStepSchema>;

/**
 * `parallel` step — declares a group of child steps that run
 * concurrently. The parallel wrapper itself is a DAG node that
 * "finishes" when every child terminates; downstream steps that
 * declare `dependsOn: [<parallel-id>]` wait for the join naturally.
 *
 * Children inherit the parallel wrapper's `dependsOn` (the DAG
 * resolver wires this up), so they all become ready at the same time
 * and the host's scheduler dispatches them up to its concurrency cap.
 *
 * Children cannot themselves be `parallel` or `condition` in Phase 2
 * — the runtime only supports a single level of nesting. The shape
 * permits other recursive cases at the type level; the spec parser
 * rejects them.
 */
export const ParallelStepSchema = BaseStepSchema.extend({
  type: z.literal("parallel"),
  steps: z
    .array(
      z.discriminatedUnion("type", [
        ScriptStepSchema,
        SshStepSchema,
        AgentStepSchema,
        HttpStepSchema,
      ]),
    )
    .min(1)
    .max(20),
});
export type ParallelStep = z.infer<typeof ParallelStepSchema>;

export const StepSchema = z.discriminatedUnion("type", [
  ScriptStepSchema,
  SshStepSchema,
  AgentStepSchema,
  HttpStepSchema,
  ConditionStepSchema,
  ParallelStepSchema,
]);
export type Step = z.infer<typeof StepSchema>;

/**
 * `post` steps run after the main DAG finalises, in YAML order
 * (sequential — no DAG). `when` decides which of them fire based on
 * the run's overall outcome:
 *   - "always":  always run.
 *   - "success": run only if every main step succeeded.
 *   - "failure": run only if any main step failed (or the run was
 *                cancelled).
 *
 * Post steps don't affect the run's terminal status — they're
 * best-effort cleanup / notification. A failing post step is logged
 * but the run still reports its main-phase outcome.
 */
const WhenSchema = z.enum(["always", "success", "failure"]);
export const PostStepSchema = z.discriminatedUnion("type", [
  ScriptStepSchema.extend({ when: WhenSchema.optional().default("always") }),
  SshStepSchema.extend({ when: WhenSchema.optional().default("always") }),
  HttpStepSchema.extend({ when: WhenSchema.optional().default("always") }),
  AgentStepSchema.extend({ when: WhenSchema.optional().default("always") }),
]);
export type PostStep = z.infer<typeof PostStepSchema>;

export const WorkflowSpecSchema = z.object({
  name: z.string().trim().min(1).max(255),
  branch: BranchSchema,
  steps: z.array(StepSchema).min(1).max(50),
  post: z.array(PostStepSchema).max(20).optional().default([]),
});
export type WorkflowSpec = z.infer<typeof WorkflowSpecSchema>;
