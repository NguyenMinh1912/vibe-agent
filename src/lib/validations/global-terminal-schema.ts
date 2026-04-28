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

export type GlobalTerminalDTO = {
  id: string;
  cwd: string;
};
