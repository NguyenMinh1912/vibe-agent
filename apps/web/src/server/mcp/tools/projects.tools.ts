import "server-only";

import { z } from "zod";

import {
  ListProjectsQuerySchema,
  ProjectKeyField,
  type ProjectDTO,
} from "@/lib/validations/project-schema";
import { getProjectByKey, listProjects } from "@/server/projects";

import { parseArgs } from "./helpers";
import type { ToolDefinition } from "./types";

function summarizeProject(project: ProjectDTO): string {
  return `${project.key}: "${project.name}" (repo: ${project.repoPath})`;
}

const listProjectsTool: ToolDefinition = {
  name: "list_projects",
  description:
    "List all projects in the workspace. Returns each project's id, key, name, and repo path.",
  inputSchema: {
    type: "object",
    additionalProperties: false,
    properties: {
      page: {
        type: "integer",
        minimum: 1,
        default: 1,
        description: "Page number (1-indexed).",
      },
      pageSize: {
        type: "integer",
        minimum: 1,
        maximum: 100,
        default: 50,
        description: "Items per page.",
      },
    },
  },
  async handler(_actor, rawArgs) {
    const query = parseArgs("list_projects", ListProjectsQuerySchema, rawArgs);
    const result = await listProjects(query);
    const summary =
      result.items.length === 0
        ? "(no projects)"
        : result.items.map(summarizeProject).join("\n");
    return {
      content: [
        { type: "text", text: summary },
        {
          type: "text",
          text: JSON.stringify(
            { ...result, items: result.items },
            null,
            2,
          ),
        },
      ],
    };
  },
};

const GetProjectByKeyArgs = z.object({
  key: ProjectKeyField,
});

const getProjectByKeyTool: ToolDefinition = {
  name: "get_project_by_key",
  description:
    "Look up a project by its unique key (e.g. 'PROJ'). Returns full project details.",
  inputSchema: {
    type: "object",
    additionalProperties: false,
    required: ["key"],
    properties: {
      key: {
        type: "string",
        description:
          "Project key (2-10 uppercase letters/digits, e.g. 'PROJ').",
      },
    },
  },
  async handler(_actor, rawArgs) {
    const { key } = parseArgs("get_project_by_key", GetProjectByKeyArgs, rawArgs);
    const project = await getProjectByKey(key);
    return {
      content: [
        { type: "text", text: summarizeProject(project) },
        { type: "text", text: JSON.stringify(project, null, 2) },
      ],
    };
  },
};

export const projectsTools: ReadonlyArray<ToolDefinition> = [
  listProjectsTool,
  getProjectByKeyTool,
];
