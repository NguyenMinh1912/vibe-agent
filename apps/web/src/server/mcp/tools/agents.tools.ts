import "server-only";

import { z } from "zod";

import {
  AgentExecutionModeSchema,
  CreateAgentSchema,
  ListAgentsQuerySchema,
  UpdateAgentSchema,
  type AgentDTO,
} from "@/lib/validations/agent-schema";
import {
  createAgent,
  deleteAgent,
  getAgentById,
  listAgents,
  updateAgent,
} from "@/server/agents";

import { parseArgs } from "./helpers";
import type { ToolDefinition } from "./types";

const AGENT_EXECUTION_MODE_VALUES = AgentExecutionModeSchema.options;

function summarizeAgent(agent: AgentDTO): string {
  const base = `Agent ${agent.id}: "${agent.name}" provider=${agent.aiProviderId} model=${agent.model} mode=${agent.executionMode}`;
  // The description is the routing hint an orchestrator reads to decide
  // which specialist to dispatch — surface it in the human-readable line.
  return agent.description ? `${base}\n  ${agent.description}` : base;
}

const listAgentsTool: ToolDefinition = {
  name: "list_agents",
  description:
    "List configured agents in this workspace, paginated. Each agent represents a Claude Code persona (name, description, provider, model, execution mode, prompt template). Use the description to decide which specialist to route work to.",
  inputSchema: {
    type: "object",
    additionalProperties: false,
    properties: {
      page: {
        type: "integer",
        minimum: 1,
        description: "1-based page number. Defaults to 1.",
      },
      pageSize: {
        type: "integer",
        minimum: 1,
        maximum: 100,
        description: "Items per page (max 100). Defaults to 20.",
      },
    },
  },
  async handler(_actor, rawArgs) {
    const query = parseArgs(
      "list_agents",
      ListAgentsQuerySchema,
      rawArgs ?? {},
    );
    const result = await listAgents(query);
    const summary =
      result.items.length === 0
        ? "(no agents)"
        : result.items.map(summarizeAgent).join("\n");
    return {
      content: [
        {
          type: "text",
          text: `${summary}\nPage ${result.page} • size ${result.pageSize} • total ${result.total}`,
        },
        { type: "text", text: JSON.stringify(result, null, 2) },
      ],
    };
  },
};

const GetAgentArgs = z.object({
  agentId: z.string().uuid({ message: "agentId must be a UUID" }),
});

const getAgentTool: ToolDefinition = {
  name: "get_agent",
  description:
    "Fetch a single agent by id. Returns its name, description, provider, model, execution mode, and prompt template.",
  inputSchema: {
    type: "object",
    additionalProperties: false,
    required: ["agentId"],
    properties: {
      agentId: {
        type: "string",
        format: "uuid",
        description: "ID of the agent to fetch.",
      },
    },
  },
  async handler(_actor, rawArgs) {
    const { agentId } = parseArgs("get_agent", GetAgentArgs, rawArgs);
    const agent = await getAgentById(agentId);
    return {
      content: [
        { type: "text", text: summarizeAgent(agent) },
        { type: "text", text: JSON.stringify(agent, null, 2) },
      ],
    };
  },
};

const createAgentTool: ToolDefinition = {
  name: "create_agent",
  description:
    "Create a new agent. The model must be one of the models configured on the chosen AI provider.",
  inputSchema: {
    type: "object",
    additionalProperties: false,
    required: ["name", "aiProviderId", "model", "executionMode"],
    properties: {
      name: {
        type: "string",
        minLength: 1,
        maxLength: 100,
        description:
          "Agent display name. Used as the @mention handle in comments (case-insensitive).",
      },
      description: {
        type: "string",
        maxLength: 500,
        description:
          "Short blurb of what the agent is for. Read by an orchestrator to route work to the right specialist.",
      },
      aiProviderId: {
        type: "string",
        format: "uuid",
        description: "ID of the AI provider this agent runs on.",
      },
      model: {
        type: "string",
        minLength: 1,
        maxLength: 100,
        description:
          "Model name. Must match one of the models on the chosen provider.",
      },
      executionMode: {
        type: "string",
        enum: [...AGENT_EXECUTION_MODE_VALUES],
        description:
          "How the agent runs: 'plan' (read-only planning), 'execute' (writes/edits), 'ask' (interactive Q&A).",
      },
      promptTemplate: {
        type: "string",
        maxLength: 10000,
        description:
          "Optional default system prompt template the agent runs with.",
      },
    },
  },
  async handler(actor, rawArgs) {
    const input = parseArgs("create_agent", CreateAgentSchema, rawArgs);
    const agent = await createAgent(input, actor.user.id);
    return {
      content: [
        { type: "text", text: summarizeAgent(agent) },
        { type: "text", text: JSON.stringify(agent, null, 2) },
      ],
    };
  },
};

const UpdateAgentArgs = z.object({
  agentId: z.string().uuid({ message: "agentId must be a UUID" }),
  patch: UpdateAgentSchema,
});

const updateAgentTool: ToolDefinition = {
  name: "update_agent",
  description:
    "Update fields on an existing agent. Only the fields provided in `patch` are changed; at least one field is required.",
  inputSchema: {
    type: "object",
    additionalProperties: false,
    required: ["agentId", "patch"],
    properties: {
      agentId: {
        type: "string",
        format: "uuid",
        description: "ID of the agent to update.",
      },
      patch: {
        type: "object",
        additionalProperties: false,
        minProperties: 1,
        properties: {
          name: { type: "string", minLength: 1, maxLength: 100 },
          description: { type: "string", maxLength: 500 },
          aiProviderId: { type: "string", format: "uuid" },
          model: { type: "string", minLength: 1, maxLength: 100 },
          executionMode: {
            type: "string",
            enum: [...AGENT_EXECUTION_MODE_VALUES],
          },
          promptTemplate: {
            type: "string",
            minLength: 1,
            maxLength: 10000,
          },
        },
        description:
          "Partial update. Provide only the fields you want to change.",
      },
    },
  },
  async handler(_actor, rawArgs) {
    const { agentId, patch } = parseArgs(
      "update_agent",
      UpdateAgentArgs,
      rawArgs,
    );
    const agent = await updateAgent(agentId, patch);
    return {
      content: [
        { type: "text", text: summarizeAgent(agent) },
        { type: "text", text: JSON.stringify(agent, null, 2) },
      ],
    };
  },
};

const DeleteAgentArgs = z.object({
  agentId: z.string().uuid({ message: "agentId must be a UUID" }),
});

const deleteAgentTool: ToolDefinition = {
  name: "delete_agent",
  description:
    "Permanently delete an agent by id. This is destructive and cannot be undone — confirm the agent is no longer needed before calling it.",
  inputSchema: {
    type: "object",
    additionalProperties: false,
    required: ["agentId"],
    properties: {
      agentId: {
        type: "string",
        format: "uuid",
        description: "ID of the agent to delete.",
      },
    },
  },
  async handler(_actor, rawArgs) {
    const { agentId } = parseArgs("delete_agent", DeleteAgentArgs, rawArgs);
    await deleteAgent(agentId);
    return {
      content: [{ type: "text", text: `Deleted agent ${agentId}.` }],
    };
  },
};

export const agentsTools: ReadonlyArray<ToolDefinition> = [
  listAgentsTool,
  getAgentTool,
  createAgentTool,
  updateAgentTool,
  deleteAgentTool,
];
