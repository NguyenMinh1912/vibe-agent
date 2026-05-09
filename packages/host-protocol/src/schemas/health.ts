import { z } from "zod";

export const HealthResponseSchema = z.object({
  ok: z.literal(true),
  /** Wire-protocol version (semver) the host service is speaking. */
  version: z.string(),
  /** Service identifier — useful in logs / multi-host setups later. */
  name: z.string(),
});
export type HealthResponse = z.infer<typeof HealthResponseSchema>;
