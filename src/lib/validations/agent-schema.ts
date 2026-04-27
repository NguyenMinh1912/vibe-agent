import { z } from "zod";

import { AgentModelSchema, type AgentModel } from "./session-schema";
import { PaginationSchema } from "./common";

export const AgentExecutionModeSchema = z.enum(["plan", "execute", "ask"]);
export type AgentExecutionMode = z.infer<typeof AgentExecutionModeSchema>;

const ConfigDirField = z
  .string()
  .trim()
  .max(1024)
  .nullable()
  .transform((v) => (v && v.length > 0 ? v : null));

export const CreateAgentSchema = z.object({
  name: z.string().trim().min(1, { message: "Name is required" }).max(100),
  model: AgentModelSchema,
  executionMode: AgentExecutionModeSchema,
  promptTemplate: z
    .string()
    .trim()
    .min(1, { message: "Prompt template is required" })
    .max(10_000),
  claudeConfigDir: ConfigDirField.optional(),
});
export type CreateAgentInput = z.infer<typeof CreateAgentSchema>;

export const UpdateAgentSchema = z
  .object({
    name: z.string().trim().min(1).max(100).optional(),
    model: AgentModelSchema.optional(),
    executionMode: AgentExecutionModeSchema.optional(),
    promptTemplate: z.string().trim().min(1).max(10_000).optional(),
    claudeConfigDir: ConfigDirField.optional(),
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
  model: AgentModel;
  executionMode: AgentExecutionMode;
  promptTemplate: string;
  claudeConfigDir: string | null;
  createdAt: string;
  updatedAt: string;
};
