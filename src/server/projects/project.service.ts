import "server-only";

import { ApiError } from "@/lib/api";
import type { Project } from "@/lib/db/schema/projects";
import type {
  CreateProjectInput,
  ListProjectsQuery,
  ProjectDTO,
} from "@/lib/validations/project-schema";

import {
  findProjectById,
  insertProject,
  listProjectsPage,
} from "./project.repository";

function toProjectDTO(row: Project): ProjectDTO {
  return {
    id: row.id,
    name: row.name,
    repoPath: row.repoPath,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export async function listProjects(q: ListProjectsQuery): Promise<{
  items: ProjectDTO[];
  total: number;
  page: number;
  pageSize: number;
}> {
  const { items, total } = await listProjectsPage(q);
  return {
    items: items.map(toProjectDTO),
    total,
    page: q.page,
    pageSize: q.pageSize,
  };
}

export async function createProject(
  input: CreateProjectInput,
): Promise<ProjectDTO> {
  const row = await insertProject({
    name: input.name,
    repoPath: input.repoPath,
  });
  return toProjectDTO(row);
}

export async function getProjectById(id: string): Promise<ProjectDTO> {
  const row = await findProjectById(id);
  if (!row) throw ApiError.notFound("Project not found");
  return toProjectDTO(row);
}
