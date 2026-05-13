import "server-only";

import { ApiError } from "@/lib/api";
import { parseWorkflowSpec, type SpecError } from "@/lib/ci-cd/spec-parse";
import type { WorkflowSpec } from "@/lib/ci-cd/spec-schema";
import {
  toRunSummaryDTO,
  toWorkflowDTO,
  type CicdWorkflowDTO,
  type CicdWorkflowSummaryDTO,
} from "@/lib/validations/ci-cd-schema";
import { findProjectById } from "@/server/projects/project.repository";

import {
  deleteWorkflow as deleteRow,
  findLatestRunByWorkflow,
  findWorkflowById,
  insertWorkflow,
  listSshCredentialsByProject,
  listWorkflowsByProject,
  updateWorkflow as updateRow,
} from "./repository";

export async function listWorkflows(
  projectId: string,
): Promise<CicdWorkflowSummaryDTO[]> {
  const rows = await listWorkflowsByProject(projectId);
  const summaries = await Promise.all(
    rows.map(async (row) => {
      const parsed = parseWorkflowSpec(row.spec);
      const branch = parsed.ok ? parsed.spec.branch : "<invalid>";
      const last = await findLatestRunByWorkflow(row.id);
      return {
        id: row.id,
        projectId: row.projectId,
        name: row.name,
        branch,
        createdAt: row.createdAt.toISOString(),
        updatedAt: row.updatedAt.toISOString(),
        lastRun: last ? toRunSummaryDTO(last) : null,
      } satisfies CicdWorkflowSummaryDTO;
    }),
  );
  return summaries;
}

export async function getWorkflow(id: string): Promise<CicdWorkflowDTO> {
  const row = await findWorkflowById(id);
  if (!row) throw ApiError.notFound("Workflow not found");
  return toWorkflowDTO(row);
}

export async function createWorkflow(input: {
  projectId: string;
  spec: string;
  createdBy: string | null;
}): Promise<CicdWorkflowDTO> {
  const project = await findProjectById(input.projectId);
  if (!project) throw ApiError.notFound("Project not found");

  const parsed = parseWorkflowSpec(input.spec);
  if (!parsed.ok) throw specError(parsed.errors);
  await assertCredentialsExist(input.projectId, parsed.spec);

  const existing = (await listWorkflowsByProject(input.projectId)).find(
    (w) => w.name === parsed.spec.name,
  );
  if (existing) {
    throw ApiError.conflict(
      `A workflow named "${parsed.spec.name}" already exists in this project`,
    );
  }

  const row = await insertWorkflow({
    projectId: input.projectId,
    name: parsed.spec.name,
    spec: input.spec,
    createdBy: input.createdBy,
  });
  return toWorkflowDTO(row);
}

export async function updateWorkflowSpec(input: {
  id: string;
  spec: string;
}): Promise<CicdWorkflowDTO> {
  const existing = await findWorkflowById(input.id);
  if (!existing) throw ApiError.notFound("Workflow not found");

  const parsed = parseWorkflowSpec(input.spec);
  if (!parsed.ok) throw specError(parsed.errors);
  await assertCredentialsExist(existing.projectId, parsed.spec);

  // If the name changed, enforce per-project uniqueness.
  if (parsed.spec.name !== existing.name) {
    const siblings = await listWorkflowsByProject(existing.projectId);
    if (
      siblings.some((s) => s.id !== existing.id && s.name === parsed.spec.name)
    ) {
      throw ApiError.conflict(
        `A workflow named "${parsed.spec.name}" already exists in this project`,
      );
    }
  }

  const row = await updateRow(input.id, {
    spec: input.spec,
    name: parsed.spec.name,
  });
  if (!row) throw ApiError.notFound("Workflow not found");
  return toWorkflowDTO(row);
}

async function assertCredentialsExist(
  projectId: string,
  spec: WorkflowSpec,
): Promise<void> {
  const sshSteps = spec.steps.filter((s) => s.type === "ssh");
  if (sshSteps.length === 0) return;
  const credentials = await listSshCredentialsByProject(projectId);
  const known = new Set(credentials.map((c) => c.name));
  const missing = sshSteps
    .filter((s) => !known.has(s.credential))
    .map((s) => ({ step: s.name, credential: s.credential }));
  if (missing.length > 0) {
    throw ApiError.unprocessable(
      `Unknown SSH credential(s): ${missing.map((m) => `"${m.credential}"`).join(", ")}. Create them under CI/CD settings first.`,
      { missing },
    );
  }
}

export async function deleteWorkflow(id: string): Promise<void> {
  const existing = await findWorkflowById(id);
  if (!existing) throw ApiError.notFound("Workflow not found");
  await deleteRow(id);
}

export function validateWorkflowSpec(
  spec: string,
):
  | { ok: true; name: string; branch: string; stepCount: number }
  | { ok: false; errors: SpecError[] } {
  const parsed = parseWorkflowSpec(spec);
  if (!parsed.ok) return { ok: false, errors: parsed.errors };
  return {
    ok: true,
    name: parsed.spec.name,
    branch: parsed.spec.branch,
    stepCount: parsed.spec.steps.length,
  };
}

function specError(errors: SpecError[]): ApiError {
  return ApiError.unprocessable("Invalid workflow spec", { errors });
}
