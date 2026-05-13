import "server-only";

import { z } from "zod";

import {
  CreateWorkflowSchema,
  UpdateWorkflowSchema,
  type CicdRunDetailDTO,
  type CicdRunSummaryDTO,
  type CicdWorkflowDTO,
  type CicdWorkflowSummaryDTO,
} from "@/lib/validations/ci-cd-schema";
import {
  cancelRun,
  createWorkflow,
  deleteWorkflow,
  getRun,
  getWorkflow,
  listRuns,
  listWorkflows,
  triggerRun,
  updateWorkflowSpec,
  validateWorkflowSpec,
} from "@/server/ci-cd";
import { getHostContextForUser, withHostContext } from "@/server/host";

import { parseArgs } from "./helpers";
import type { ToolDefinition } from "./types";

// Shared description fragment so every spec-accepting tool teaches the
// model the same YAML shape. The parser also rejects unknown keys, so
// the schema below is exhaustive.
const SPEC_FORMAT_DOC = `The spec is YAML with shape:
  name: <workflow name, 1-255 chars>
  branch: <git branch the run checks out>
  steps:                                    # 1-50 steps
    - type: script                          # or "ssh"
      name: <step name>
      script: |                             # shell script body
        echo hello
      workingDir: apps/web                  # optional, relative to worktree
      env:                                  # optional string→string map
        NODE_ENV: production
      continueOnError: false                # optional, default false
    - type: ssh
      name: deploy
      credential: <ssh credential name>     # must exist for the project
      script: |
        cd /var/app && ./restart.sh`;

function summarizeWorkflow(w: CicdWorkflowDTO): string {
  return `Workflow ${w.id} "${w.name}" (project ${w.projectId}, v${w.specVersion})`;
}

function summarizeWorkflowRow(w: CicdWorkflowSummaryDTO): string {
  const last = w.lastRun
    ? `last=${w.lastRun.status} (${w.lastRun.createdAt})`
    : "no runs";
  return `${w.id} "${w.name}" branch=${w.branch} • ${last}`;
}

function summarizeRun(run: CicdRunSummaryDTO): string {
  const finished = run.finishedAt ?? "—";
  return `Run ${run.id} [${run.status}] branch=${run.branchName} finished=${finished}`;
}

function summarizeRunDetail(run: CicdRunDetailDTO): string {
  const stepLines = run.steps
    .map(
      (s) =>
        `  - [${s.status}] ${s.name} (${s.type}, step ${s.stepIndex}, exit=${s.exitCode ?? "—"})`,
    )
    .join("\n");
  return `Run ${run.id} of "${run.workflowName}" [${run.status}] branch=${run.branchName}\n${stepLines || "  (no steps)"}`;
}

const ListWorkflowsArgs = z.object({
  projectId: z.string().uuid({ message: "projectId must be a UUID" }),
});

const listWorkflowsTool: ToolDefinition = {
  name: "list_ci_cd_workflows",
  description:
    "List the CI/CD workflows configured for a project. Returns each workflow's id, name, target branch, and the status of its most recent run.",
  inputSchema: {
    type: "object",
    additionalProperties: false,
    required: ["projectId"],
    properties: {
      projectId: {
        type: "string",
        format: "uuid",
        description: "ID of the project whose workflows should be listed.",
      },
    },
  },
  async handler(_actor, rawArgs) {
    const { projectId } = parseArgs(
      "list_ci_cd_workflows",
      ListWorkflowsArgs,
      rawArgs,
    );
    const items = await listWorkflows(projectId);
    const summary =
      items.length === 0
        ? "(no workflows)"
        : items.map(summarizeWorkflowRow).join("\n");
    return {
      content: [
        { type: "text", text: summary },
        { type: "text", text: JSON.stringify(items, null, 2) },
      ],
    };
  },
};

const GetWorkflowArgs = z.object({
  workflowId: z.string().uuid({ message: "workflowId must be a UUID" }),
});

const getWorkflowTool: ToolDefinition = {
  name: "get_ci_cd_workflow",
  description:
    "Fetch a CI/CD workflow by id. Returns the full YAML spec along with metadata (name, projectId, spec version, timestamps).",
  inputSchema: {
    type: "object",
    additionalProperties: false,
    required: ["workflowId"],
    properties: {
      workflowId: {
        type: "string",
        format: "uuid",
        description: "ID of the workflow to fetch.",
      },
    },
  },
  async handler(_actor, rawArgs) {
    const { workflowId } = parseArgs(
      "get_ci_cd_workflow",
      GetWorkflowArgs,
      rawArgs,
    );
    const workflow = await getWorkflow(workflowId);
    return {
      content: [
        { type: "text", text: summarizeWorkflow(workflow) },
        { type: "text", text: JSON.stringify(workflow, null, 2) },
      ],
    };
  },
};

const CreateWorkflowArgs = z.object({
  projectId: z.string().uuid({ message: "projectId must be a UUID" }),
  spec: CreateWorkflowSchema.shape.spec,
});

const createWorkflowTool: ToolDefinition = {
  name: "create_ci_cd_workflow",
  description: `Create a new CI/CD workflow for a project from a YAML spec. The top-level 'name:' becomes the workflow's display name and must be unique within the project. SSH steps must reference an SSH credential that already exists for the project.\n\n${SPEC_FORMAT_DOC}`,
  inputSchema: {
    type: "object",
    additionalProperties: false,
    required: ["projectId", "spec"],
    properties: {
      projectId: {
        type: "string",
        format: "uuid",
        description: "ID of the project that will own the workflow.",
      },
      spec: {
        type: "string",
        minLength: 1,
        maxLength: 64_000,
        description: "YAML workflow spec (see tool description for shape).",
      },
    },
  },
  async handler(actor, rawArgs) {
    const input = parseArgs(
      "create_ci_cd_workflow",
      CreateWorkflowArgs,
      rawArgs,
    );
    const workflow = await createWorkflow({
      projectId: input.projectId,
      spec: input.spec,
      createdBy: actor.user.id,
    });
    return {
      content: [
        { type: "text", text: `Created ${summarizeWorkflow(workflow)}` },
        { type: "text", text: JSON.stringify(workflow, null, 2) },
      ],
    };
  },
};

const UpdateWorkflowArgs = z.object({
  workflowId: z.string().uuid({ message: "workflowId must be a UUID" }),
  spec: UpdateWorkflowSchema.shape.spec,
});

const updateWorkflowTool: ToolDefinition = {
  name: "update_ci_cd_workflow",
  description: `Replace a workflow's YAML spec. The spec is fully revalidated; renaming via the top-level 'name:' enforces per-project uniqueness.\n\n${SPEC_FORMAT_DOC}`,
  inputSchema: {
    type: "object",
    additionalProperties: false,
    required: ["workflowId", "spec"],
    properties: {
      workflowId: {
        type: "string",
        format: "uuid",
        description: "ID of the workflow to update.",
      },
      spec: {
        type: "string",
        minLength: 1,
        maxLength: 64_000,
        description: "Replacement YAML spec.",
      },
    },
  },
  async handler(_actor, rawArgs) {
    const input = parseArgs(
      "update_ci_cd_workflow",
      UpdateWorkflowArgs,
      rawArgs,
    );
    const workflow = await updateWorkflowSpec({
      id: input.workflowId,
      spec: input.spec,
    });
    return {
      content: [
        { type: "text", text: `Updated ${summarizeWorkflow(workflow)}` },
        { type: "text", text: JSON.stringify(workflow, null, 2) },
      ],
    };
  },
};

const DeleteWorkflowArgs = z.object({
  workflowId: z.string().uuid({ message: "workflowId must be a UUID" }),
});

const deleteWorkflowTool: ToolDefinition = {
  name: "delete_ci_cd_workflow",
  description:
    "Delete a CI/CD workflow. Historical runs are deleted along with it.",
  inputSchema: {
    type: "object",
    additionalProperties: false,
    required: ["workflowId"],
    properties: {
      workflowId: {
        type: "string",
        format: "uuid",
        description: "ID of the workflow to delete.",
      },
    },
  },
  async handler(_actor, rawArgs) {
    const { workflowId } = parseArgs(
      "delete_ci_cd_workflow",
      DeleteWorkflowArgs,
      rawArgs,
    );
    await deleteWorkflow(workflowId);
    return {
      content: [
        { type: "text", text: `Deleted workflow ${workflowId}` },
      ],
    };
  },
};

const ValidateWorkflowArgs = z.object({
  spec: z.string().min(1).max(64_000),
});

const validateWorkflowTool: ToolDefinition = {
  name: "validate_ci_cd_workflow_spec",
  description: `Validate a YAML workflow spec without persisting it. Returns { ok: true, name, branch, stepCount } on success or { ok: false, errors: [{ path, message, line, col }] } on failure. Use this to dry-run before create/update.\n\n${SPEC_FORMAT_DOC}`,
  inputSchema: {
    type: "object",
    additionalProperties: false,
    required: ["spec"],
    properties: {
      spec: {
        type: "string",
        minLength: 1,
        maxLength: 64_000,
        description: "YAML workflow spec to validate.",
      },
    },
  },
  async handler(_actor, rawArgs) {
    const { spec } = parseArgs(
      "validate_ci_cd_workflow_spec",
      ValidateWorkflowArgs,
      rawArgs,
    );
    const result = validateWorkflowSpec(spec);
    const summary = result.ok
      ? `Spec OK: "${result.name}" on ${result.branch} (${result.stepCount} step${result.stepCount === 1 ? "" : "s"})`
      : `Spec INVALID: ${result.errors.length} error(s)`;
    return {
      content: [
        { type: "text", text: summary },
        { type: "text", text: JSON.stringify(result, null, 2) },
      ],
    };
  },
};

const ListRunsArgs = z.object({
  workflowId: z.string().uuid({ message: "workflowId must be a UUID" }),
});

const listRunsTool: ToolDefinition = {
  name: "list_ci_cd_runs",
  description:
    "List recent runs for a CI/CD workflow, newest first. Each entry includes status, branch, exit code, and timestamps.",
  inputSchema: {
    type: "object",
    additionalProperties: false,
    required: ["workflowId"],
    properties: {
      workflowId: {
        type: "string",
        format: "uuid",
        description: "ID of the workflow whose runs should be listed.",
      },
    },
  },
  async handler(_actor, rawArgs) {
    const { workflowId } = parseArgs(
      "list_ci_cd_runs",
      ListRunsArgs,
      rawArgs,
    );
    const items = await listRuns(workflowId);
    const summary =
      items.length === 0
        ? "(no runs)"
        : items.map(summarizeRun).join("\n");
    return {
      content: [
        { type: "text", text: summary },
        { type: "text", text: JSON.stringify(items, null, 2) },
      ],
    };
  },
};

const GetRunArgs = z.object({
  runId: z.string().uuid({ message: "runId must be a UUID" }),
});

const getRunTool: ToolDefinition = {
  name: "get_ci_cd_run",
  description:
    "Fetch a CI/CD run by id, including its per-step status and the spec snapshot it was launched against.",
  inputSchema: {
    type: "object",
    additionalProperties: false,
    required: ["runId"],
    properties: {
      runId: {
        type: "string",
        format: "uuid",
        description: "ID of the run to fetch.",
      },
    },
  },
  async handler(_actor, rawArgs) {
    const { runId } = parseArgs("get_ci_cd_run", GetRunArgs, rawArgs);
    const run = await getRun(runId);
    return {
      content: [
        { type: "text", text: summarizeRunDetail(run) },
        { type: "text", text: JSON.stringify(run, null, 2) },
      ],
    };
  },
};

const TriggerRunArgs = z.object({
  workflowId: z.string().uuid({ message: "workflowId must be a UUID" }),
});

const triggerRunTool: ToolDefinition = {
  name: "trigger_ci_cd_run",
  description:
    "Trigger a new run of a CI/CD workflow. Returns the pending run; use `get_ci_cd_run` to poll for status.",
  inputSchema: {
    type: "object",
    additionalProperties: false,
    required: ["workflowId"],
    properties: {
      workflowId: {
        type: "string",
        format: "uuid",
        description: "ID of the workflow to trigger.",
      },
    },
  },
  async handler(actor, rawArgs) {
    const { workflowId } = parseArgs(
      "trigger_ci_cd_run",
      TriggerRunArgs,
      rawArgs,
    );
    // Bind the actor's active host into AsyncLocalStorage so triggerRun's
    // `currentHostId()` resolves to it; otherwise CICD_RUN_ON_HOST trips
    // the "no host paired" guard even when the user has linked a host.
    const hostCtx = await getHostContextForUser(actor.user.id);
    const run = await withHostContext(hostCtx, () =>
      triggerRun({
        workflowId,
        triggeredBy: actor.user.id,
      }),
    );
    return {
      content: [
        { type: "text", text: `Triggered ${summarizeRun(run)}` },
        { type: "text", text: JSON.stringify(run, null, 2) },
      ],
    };
  },
};

const CancelRunArgs = z.object({
  runId: z.string().uuid({ message: "runId must be a UUID" }),
});

const cancelRunTool: ToolDefinition = {
  name: "cancel_ci_cd_run",
  description:
    "Cancel a pending or running CI/CD run. The currently-executing step is killed and remaining steps are marked cancelled. Already-terminal runs return a conflict error.",
  inputSchema: {
    type: "object",
    additionalProperties: false,
    required: ["runId"],
    properties: {
      runId: {
        type: "string",
        format: "uuid",
        description: "ID of the run to cancel.",
      },
    },
  },
  async handler(_actor, rawArgs) {
    const { runId } = parseArgs("cancel_ci_cd_run", CancelRunArgs, rawArgs);
    const run = await cancelRun(runId);
    return {
      content: [
        { type: "text", text: `Cancelled ${summarizeRun(run)}` },
        { type: "text", text: JSON.stringify(run, null, 2) },
      ],
    };
  },
};

export const ciCdTools: ReadonlyArray<ToolDefinition> = [
  listWorkflowsTool,
  getWorkflowTool,
  createWorkflowTool,
  updateWorkflowTool,
  deleteWorkflowTool,
  validateWorkflowTool,
  listRunsTool,
  getRunTool,
  triggerRunTool,
  cancelRunTool,
];
