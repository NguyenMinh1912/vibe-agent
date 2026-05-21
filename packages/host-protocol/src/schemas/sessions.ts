import { z } from "zod";

export const RunningSessionEntrySchema = z.object({
  sessionId: z.string(),
  processName: z.string(),
  status: z.enum(["running", "pending"]),
});
export type RunningSessionEntry = z.infer<typeof RunningSessionEntrySchema>;

export const ListRunningSessionsResponseSchema = z.array(
  RunningSessionEntrySchema,
);
export type ListRunningSessionsResponse = z.infer<
  typeof ListRunningSessionsResponseSchema
>;
