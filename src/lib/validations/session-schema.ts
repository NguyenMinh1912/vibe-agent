import { z } from "zod";

export const SessionStatusSchema = z.enum([
  "pending",
  "running",
  "stopped",
  "done",
]);
export type SessionStatus = z.infer<typeof SessionStatusSchema>;

export const CreateSessionSchema = z.object({
  issueId: z.string().uuid(),
});
export type CreateSessionInput = z.infer<typeof CreateSessionSchema>;

export const ListSessionsQuerySchema = z.object({
  issueId: z.string().uuid(),
});
export type ListSessionsQuery = z.infer<typeof ListSessionsQuerySchema>;

export const SessionIdParamsSchema = z.object({
  id: z.string().uuid(),
});

export const InputSchema = z.object({
  data: z.string().max(8192),
});
export type SessionInputPayload = z.infer<typeof InputSchema>;

export type SessionDTO = {
  id: string;
  issueId: string;
  worktreePath: string | null;
  branchName: string | null;
  tmuxSessionName: string | null;
  status: SessionStatus;
  createdAt: string;
  updatedAt: string;
};
