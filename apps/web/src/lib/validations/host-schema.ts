import { z } from "zod";

export const CreateHostSchema = z.object({
  name: z.string().trim().min(1, { message: "Name is required" }).max(100),
});
export type CreateHostInput = z.infer<typeof CreateHostSchema>;

export const UpdateHostSchema = z
  .object({
    name: z.string().trim().min(1).max(100).optional(),
  })
  .refine((v) => Object.keys(v).length > 0, {
    message: "At least one field is required",
  });
export type UpdateHostInput = z.infer<typeof UpdateHostSchema>;

export const SetActiveHostSchema = z.object({
  /** `null` clears the user's current selection. */
  hostId: z.string().uuid().nullable(),
});
export type SetActiveHostInput = z.infer<typeof SetActiveHostSchema>;

export const HostRoleSchema = z.enum(["owner", "admin", "member"]);
export type HostRole = z.infer<typeof HostRoleSchema>;

export const HostStatusSchema = z.enum([
  "awaiting_connection",
  "connected",
  "disconnected",
]);
export type HostStatus = z.infer<typeof HostStatusSchema>;

export type HostClientInfo = {
  hostname?: string;
  platform?: string;
  appVersion?: string;
};

export type HostDTO = {
  id: string;
  name: string;
  status: HostStatus;
  /** Role the current user has on this host. */
  role: HostRole;
  tokenPrefix: string;
  protocolVersion: string | null;
  clientInfo: HostClientInfo | null;
  lastSeenAt: string | null;
  createdAt: string;
  updatedAt: string;
};

/**
 * Returned by `POST /api/v1/hosts` and `POST /api/v1/hosts/:id/rotate-token`.
 * The plaintext token is shown to the user once and never persisted —
 * it can't be recovered after this response.
 */
export type CreatedHostKeyDTO = {
  host: HostDTO;
  token: string;
};
