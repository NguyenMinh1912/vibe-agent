import { z } from "zod";

export const GlobalTerminalIdParamsSchema = z.object({
  id: z.string().uuid({ message: "id must be a UUID" }),
});

export const GlobalTerminalInputSchema = z.object({
  data: z.string().max(8192),
});
export type GlobalTerminalInputPayload = z.infer<
  typeof GlobalTerminalInputSchema
>;

export const CreateGlobalTerminalSchema = z.object({
  title: z.string().trim().min(1).max(80).optional(),
});
export type CreateGlobalTerminalInput = z.infer<
  typeof CreateGlobalTerminalSchema
>;

export const UpdateGlobalTerminalSchema = z.object({
  title: z.string().trim().min(1).max(80),
});
export type UpdateGlobalTerminalInput = z.infer<
  typeof UpdateGlobalTerminalSchema
>;

export type GlobalTerminalDTO = {
  id: string;
  title: string;
  cwd: string;
};
