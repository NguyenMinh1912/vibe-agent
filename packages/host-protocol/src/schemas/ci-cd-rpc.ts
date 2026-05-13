import { z } from "zod";

/**
 * RPC surface the host exposes for the CI/CD runtime (web → host over
 * the agent-link WS). All RPCs are fire-then-stream: the response only
 * confirms the host registered the request; lifecycle continues via
 * outbox events shaped by `ci-cd-events.ts`.
 *
 * The discriminated `kind: "script"|"ssh"` mirrors the user-facing spec
 * step schema (`apps/web/src/lib/ci-cd/spec-schema.ts`). On the wire we
 * use `kind` (not `type`) so the field doesn't collide with the spec's
 * own `type` if both ever travel together.
 */

const EnvSchema = z.record(z.string().min(1).max(255), z.string().max(8192));

const BaseStepInputSchema = z.object({
  stepRunId: z.string().min(1).max(64),
  index: z.number().int().nonnegative(),
  name: z.string().min(1).max(100),
  workingDir: z.string().min(1).max(1024).optional(),
  env: EnvSchema.optional(),
  continueOnError: z.boolean(),
  script: z.string().min(1).max(64_000),
});

export const CicdScriptStepInputSchema = BaseStepInputSchema.extend({
  kind: z.literal("script"),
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

export const CicdSshStepInputSchema = BaseStepInputSchema.extend({
  kind: z.literal("ssh"),
  credential: CicdSshCredentialInputSchema,
});
export type CicdSshStepInput = z.infer<typeof CicdSshStepInputSchema>;

export const CicdStepInputSchema = z.discriminatedUnion("kind", [
  CicdScriptStepInputSchema,
  CicdSshStepInputSchema,
]);
export type CicdStepInput = z.infer<typeof CicdStepInputSchema>;

// ---- startRun --------------------------------------------------------

export const CicdStartRunRequestSchema = z.object({
  runId: z.string().min(1).max(64),
  repoPath: z.string().min(1),
  workflowName: z.string().min(1).max(255),
  baseBranch: z.string().min(1).max(255),
  steps: z.array(CicdStepInputSchema).min(1).max(50),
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
