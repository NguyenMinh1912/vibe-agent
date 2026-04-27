import { z } from "zod";

import { PaginationSchema } from "./common";

export const AgentExecutionModeSchema = z.enum(["plan", "execute", "ask"]);
export type AgentExecutionMode = z.infer<typeof AgentExecutionModeSchema>;

export const CreateAgentSchema = z.object({
  name: z.string().trim().min(1, { message: "Name is required" }).max(100),
  aiProviderId: z
    .string()
    .uuid({ message: "Choose an AI provider" }),
  model: z
    .string()
    .trim()
    .min(1, { message: "Model is required" })
    .max(100),
  executionMode: AgentExecutionModeSchema,
  promptTemplate: z
    .string()
    .trim()
    .min(1, { message: "Prompt template is required" })
    .max(10_000),
});
export type CreateAgentInput = z.infer<typeof CreateAgentSchema>;

export const UpdateAgentSchema = z
  .object({
    name: z.string().trim().min(1).max(100).optional(),
    aiProviderId: z.string().uuid().optional(),
    model: z.string().trim().min(1).max(100).optional(),
    executionMode: AgentExecutionModeSchema.optional(),
    promptTemplate: z.string().trim().min(1).max(10_000).optional(),
  })
  .refine((v) => Object.keys(v).length > 0, {
    message: "At least one field is required",
  });
export type UpdateAgentInput = z.infer<typeof UpdateAgentSchema>;

export const ListAgentsQuerySchema = PaginationSchema;
export type ListAgentsQuery = z.infer<typeof ListAgentsQuerySchema>;

export type AgentDTO = {
  id: string;
  name: string;
  aiProviderId: string;
  model: string;
  executionMode: AgentExecutionMode;
  promptTemplate: string;
  createdAt: string;
  updatedAt: string;
};
