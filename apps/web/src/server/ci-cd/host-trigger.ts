import "server-only";

import type {
  CicdPostStepInput,
  CicdStartRunRequest,
  CicdStepInput,
} from "@vibe/host-protocol";

import { ApiError } from "@/lib/api";
import type { ResolvedStep } from "@/lib/ci-cd/dag";
import type { PostStep, WorkflowSpec } from "@/lib/ci-cd/spec-schema";
import type { CicdStepRun } from "@/lib/db/schema/ci-cd";
import { getHostClient } from "@/server/host";

import { createCicdLogger } from "./log";
import { resolveCredential } from "./ssh-credential.service";

const log = createCicdLogger("ci-cd-trigger");

/**
 * Build the `cicd.startRun` RPC payload for a freshly-triggered run
 * and dispatch it to the paired host. Mirrors the work the legacy
 * `run-orchestrator.ts` does at the trigger boundary — credential
 * resolution + step ordering — and hands the orchestration off to
 * apps/host's runtime.
 *
 * Step ordering: we pass `stepRows` (already inserted in PG) zipped
 * with `resolvedSteps` (DAG-resolved spec) so each item carries its
 * `stepRunId` (PG primary key) and its DAG metadata (`id`, `dependsOn`).
 * The host uses that pairing to write the matching outbox events back.
 *
 * Credentials: SSH steps' plaintext secrets travel in the RPC payload
 * once and only once (Plan §9 Q2). The host wipes them from memory +
 * keyfiles on run finalize.
 */
export async function triggerRunOnHost(input: {
  runId: string;
  hostId: string;
  projectId: string;
  repoPath: string;
  workflowName: string;
  spec: WorkflowSpec;
  resolvedSteps: ResolvedStep[];
  stepRows: CicdStepRun[];
  /** Always-run hooks (cleanup, notifications). Sequential post-phase. */
  postSteps: PostStep[];
  postStepRows: CicdStepRun[];
}): Promise<void> {
  if (input.stepRows.length !== input.resolvedSteps.length) {
    throw ApiError.unprocessable(
      `step rows / spec mismatch (rows=${input.stepRows.length} vs spec=${input.resolvedSteps.length})`,
    );
  }

  const steps: CicdStepInput[] = await Promise.all(
    input.resolvedSteps.map(async (step, index) => {
      const row = input.stepRows[index];
      if (!row || row.stepIndex !== index) {
        throw ApiError.unprocessable(
          `step row for index ${index} missing or out of order`,
        );
      }
      const common = {
        stepRunId: row.id,
        index,
        id: step.id,
        dependsOn: step.dependsOn,
        name: step.name,
        workingDir: step.workingDir,
        env: step.env,
        continueOnError: step.continueOnError,
        retry: step.retry,
        timeoutSeconds: step.timeoutSeconds,
      };
      if (step.type === "script") {
        return {
          kind: "script",
          ...common,
          script: step.script,
        } satisfies CicdStepInput;
      }
      if (step.type === "agent") {
        return {
          kind: "agent",
          ...common,
          prompt: step.prompt,
          maxTurns: step.maxTurns,
          tools: step.tools,
          disallowedTools: step.disallowedTools,
          model: step.model,
          systemPrompt: step.systemPrompt,
          credentialEnv: step.credentialEnv,
        } satisfies CicdStepInput;
      }
      if (step.type === "http") {
        return {
          kind: "http",
          ...common,
          method: step.method,
          url: step.url,
          headers: step.headers,
          body: step.body,
          expectStatus: step.expectStatus,
          requestTimeoutSeconds: step.requestTimeoutSeconds,
        } satisfies CicdStepInput;
      }
      if (step.type === "condition") {
        return {
          kind: "condition",
          ...common,
          if: step.if,
          then: step.then,
          else: step.else,
        } satisfies CicdStepInput;
      }
      if (step.type === "parallel") {
        return {
          kind: "parallel",
          ...common,
          // Children ids were filled by the DAG resolver; they always
          // exist on a parallel wrapper post-resolve.
          children: step.children ?? [],
        } satisfies CicdStepInput;
      }
      const credential = await resolveCredential({
        projectId: input.projectId,
        name: step.credential,
      });
      return {
        kind: "ssh",
        ...common,
        script: step.script,
        credential: {
          host: credential.host,
          port: credential.port,
          user: credential.user,
          authType: credential.authType,
          secret: credential.secret,
        },
      } satisfies CicdStepInput;
    }),
  );

  const postSteps: CicdPostStepInput[] = await Promise.all(
    input.postSteps.map(async (step, ix) => {
      const row = input.postStepRows[ix];
      if (!row) {
        throw ApiError.unprocessable(
          `post step row for index ${ix} missing`,
        );
      }
      return buildPostStepInput({
        step,
        row,
        index: input.resolvedSteps.length + ix,
        projectId: input.projectId,
      });
    }),
  );

  const payload: CicdStartRunRequest = {
    runId: input.runId,
    repoPath: input.repoPath,
    workflowName: input.workflowName,
    baseBranch: input.spec.branch,
    steps,
    postSteps,
  };

  log.info("dispatching cicd.startRun RPC", {
    runId: input.runId,
    hostId: input.hostId,
    workflow: input.workflowName,
    baseBranch: input.spec.branch,
    steps: steps.length,
    postSteps: postSteps.length,
  });
  const host = getHostClient(input.hostId);
  await host.cicdStartRun(payload);
  log.info("cicd.startRun accepted by host", {
    runId: input.runId,
    hostId: input.hostId,
  });
}

// ---- Post step conversion -------------------------------------------

async function buildPostStepInput(input: {
  step: PostStep;
  row: CicdStepRun;
  index: number;
  projectId: string;
}): Promise<CicdPostStepInput> {
  const { step, row, index } = input;
  // Post steps don't participate in the DAG — they get a synthetic id
  // ("post-<index>") and empty dependsOn. The host's post-phase
  // scheduler iterates in array order.
  const common = {
    stepRunId: row.id,
    index,
    id: `post-${index}`,
    dependsOn: [] as string[],
    name: step.name,
    workingDir: step.workingDir,
    env: step.env,
    continueOnError: step.continueOnError,
    retry: step.retry,
    timeoutSeconds: step.timeoutSeconds,
    when: step.when,
  };
  if (step.type === "script") {
    return {
      kind: "script",
      ...common,
      script: step.script,
    } satisfies CicdPostStepInput;
  }
  if (step.type === "agent") {
    return {
      kind: "agent",
      ...common,
      prompt: step.prompt,
      maxTurns: step.maxTurns,
      tools: step.tools,
      disallowedTools: step.disallowedTools,
      model: step.model,
      systemPrompt: step.systemPrompt,
      credentialEnv: step.credentialEnv,
    } satisfies CicdPostStepInput;
  }
  if (step.type === "http") {
    return {
      kind: "http",
      ...common,
      method: step.method,
      url: step.url,
      headers: step.headers,
      body: step.body,
      expectStatus: step.expectStatus,
      requestTimeoutSeconds: step.requestTimeoutSeconds,
    } satisfies CicdPostStepInput;
  }
  // SSH branch
  const credential = await resolveCredential({
    projectId: input.projectId,
    name: step.credential,
  });
  return {
    kind: "ssh",
    ...common,
    script: step.script,
    credential: {
      host: credential.host,
      port: credential.port,
      user: credential.user,
      authType: credential.authType,
      secret: credential.secret,
    },
  } satisfies CicdPostStepInput;
}

/**
 * Optimistic cancel: web flips `cicd_runs.status` first (so the UI
 * updates instantly), then RPCs the host to stop the controller.
 * Failures on the RPC don't roll back the optimistic flip — the
 * outbox will reconcile when the host comes back.
 */
export async function cancelRunOnHost(input: {
  runId: string;
  hostId: string;
}): Promise<void> {
  log.info("dispatching cicd.cancelRun RPC", {
    runId: input.runId,
    hostId: input.hostId,
  });
  const host = getHostClient(input.hostId);
  await host.cicdCancelRun(input.runId);
}

/**
 * Delete: web waits for terminal status (enforced by run.service)
 * then asks the host to drop the worktree + SQLite state. Web's PG
 * row is deleted by the caller after this resolves.
 */
export async function removeRunOnHost(input: {
  runId: string;
  hostId: string;
  repoPath: string;
  worktreePath: string;
}): Promise<void> {
  log.info("dispatching cicd.removeWorktree RPC", {
    runId: input.runId,
    hostId: input.hostId,
    worktreePath: input.worktreePath,
  });
  const host = getHostClient(input.hostId);
  await host.cicdRemoveWorktreeAndState({
    runId: input.runId,
    repoPath: input.repoPath,
    worktreePath: input.worktreePath,
  });
}
