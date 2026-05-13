import { z } from "zod";

import type {
  CicdRun,
  CicdSshCredential,
  CicdStepRun,
  CicdWorkflow,
} from "@/lib/db/schema/ci-cd";

export const CicdWorkflowIdParamsSchema = z.object({
  id: z.string().uuid(),
});

export const CicdRunIdParamsSchema = z.object({
  id: z.string().uuid(),
});

export const CicdProjectIdParamsSchema = z.object({
  id: z.string().uuid(),
});

export const CreateWorkflowSchema = z.object({
  // YAML text. Server parses + validates against the WorkflowSpec Zod
  // schema before insert. The top-level `name:` becomes the row's name.
  spec: z.string().min(1).max(64_000),
});
export type CreateWorkflowInput = z.infer<typeof CreateWorkflowSchema>;

export const UpdateWorkflowSchema = z.object({
  spec: z.string().min(1).max(64_000),
});
export type UpdateWorkflowInput = z.infer<typeof UpdateWorkflowSchema>;

export const ValidateWorkflowSchema = z.object({
  projectId: z.string().uuid(),
  spec: z.string().min(1).max(64_000),
});
export type ValidateWorkflowInput = z.infer<typeof ValidateWorkflowSchema>;

export const CicdRunStatusSchema = z.enum([
  "pending",
  "running",
  "success",
  "failed",
  "cancelled",
]);
export type CicdRunStatus = z.infer<typeof CicdRunStatusSchema>;

export const CicdStepStatusSchema = z.enum([
  "pending",
  "running",
  "success",
  "failed",
  "skipped",
  "cancelled",
]);
export type CicdStepStatus = z.infer<typeof CicdStepStatusSchema>;

export type CicdWorkflowDTO = {
  id: string;
  projectId: string;
  name: string;
  spec: string;
  specVersion: number;
  createdAt: string;
  updatedAt: string;
};

export type CicdWorkflowSummaryDTO = {
  id: string;
  projectId: string;
  name: string;
  branch: string;
  createdAt: string;
  updatedAt: string;
  lastRun: CicdRunSummaryDTO | null;
};

export type CicdRunSummaryDTO = {
  id: string;
  workflowId: string;
  status: CicdRunStatus;
  branchName: string;
  exitCode: number | null;
  commitSha: string | null;
  filesChanged: number | null;
  startedAt: string | null;
  finishedAt: string | null;
  createdAt: string;
};

export type CicdStepRunDTO = {
  id: string;
  runId: string;
  stepIndex: number;
  stepId: string;
  type: string;
  name: string;
  status: CicdStepStatus;
  exitCode: number | null;
  startedAt: string | null;
  finishedAt: string | null;
  // True once the host has allocated a log file for the step. The UI uses
  // this to decide whether to open the log stream — connecting before the
  // file exists produces an empty SSE response that EventSource reports
  // as a disconnect.
  hasLogs: boolean;
};

export type CicdRunDetailDTO = CicdRunSummaryDTO & {
  specSnapshot: string;
  workflowName: string;
  triggeredBy: string | null;
  steps: CicdStepRunDTO[];
};

export function toWorkflowDTO(row: CicdWorkflow): CicdWorkflowDTO {
  return {
    id: row.id,
    projectId: row.projectId,
    name: row.name,
    spec: row.spec,
    specVersion: row.specVersion,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export function toRunSummaryDTO(row: CicdRun): CicdRunSummaryDTO {
  return {
    id: row.id,
    workflowId: row.workflowId,
    status: row.status,
    branchName: row.branchName,
    exitCode: row.exitCode,
    commitSha: row.commitSha,
    filesChanged: row.filesChanged,
    startedAt: row.startedAt?.toISOString() ?? null,
    finishedAt: row.finishedAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
  };
}

// ---- SSH credentials ----------------------------------------------------

export const CicdSshAuthTypeSchema = z.enum(["key", "password"]);
export type CicdSshAuthType = z.infer<typeof CicdSshAuthTypeSchema>;

const SshNameSchema = z.string().trim().min(1).max(100);
const SshHostSchema = z.string().trim().min(1).max(255);
const SshUserSchema = z.string().trim().min(1).max(64);
const SshPortSchema = z.number().int().min(1).max(65535);
const SshSecretSchema = z.string().min(1).max(64_000);

export const CreateSshCredentialSchema = z.object({
  name: SshNameSchema,
  host: SshHostSchema,
  port: SshPortSchema.optional(),
  user: SshUserSchema,
  authType: CicdSshAuthTypeSchema,
  secret: SshSecretSchema,
});
export type CreateSshCredentialInput = z.infer<typeof CreateSshCredentialSchema>;

// Secret is optional on update so the user can rename without re-entering
// the private key. Auth type changes require the secret too (server
// enforces this).
export const UpdateSshCredentialSchema = z.object({
  name: SshNameSchema.optional(),
  host: SshHostSchema.optional(),
  port: SshPortSchema.optional(),
  user: SshUserSchema.optional(),
  authType: CicdSshAuthTypeSchema.optional(),
  secret: SshSecretSchema.optional(),
});
export type UpdateSshCredentialInput = z.infer<typeof UpdateSshCredentialSchema>;

export const CicdSshCredentialIdParamsSchema = z.object({
  id: z.string().uuid(),
});

// Public DTO never includes the ciphertext/nonce — secrets are write-only
// over the API. The fingerprint is the only thing about the secret that
// shows up in lists.
export type CicdSshCredentialDTO = {
  id: string;
  projectId: string;
  name: string;
  host: string;
  port: number;
  user: string;
  authType: CicdSshAuthType;
  fingerprint: string | null;
  createdAt: string;
  updatedAt: string;
};

export function toSshCredentialDTO(
  row: CicdSshCredential,
): CicdSshCredentialDTO {
  return {
    id: row.id,
    projectId: row.projectId,
    name: row.name,
    host: row.host,
    port: row.port,
    user: row.user,
    authType: row.authType,
    fingerprint: row.fingerprint,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export function toStepRunDTO(row: CicdStepRun): CicdStepRunDTO {
  return {
    id: row.id,
    runId: row.runId,
    stepIndex: row.stepIndex,
    stepId: row.stepId,
    type: row.type,
    name: row.name,
    status: row.status,
    exitCode: row.exitCode,
    startedAt: row.startedAt?.toISOString() ?? null,
    finishedAt: row.finishedAt?.toISOString() ?? null,
    hasLogs: row.logPath != null,
  };
}
