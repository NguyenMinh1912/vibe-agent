import { z } from "zod";

import {
  ApiError,
  handler,
  noContent,
  parseParams,
  requireSession,
} from "@/lib/api";
import { findAccessibleHost } from "@/server/hosts/host.repository";
import { getLocalInstallManager } from "@/server/install";

const ParamsSchema = z.object({
  jobId: z.string().uuid(),
});

export const POST = handler<{ jobId: string }>(async (req, ctx) => {
  const session = await requireSession(req);
  const { jobId } = parseParams(await ctx.params, ParamsSchema);

  const manager = getLocalInstallManager();
  const job = await manager.getJob(jobId);
  if (!job) throw ApiError.notFound("Install job not found");

  const host = await findAccessibleHost(session.user.id, job.hostId);
  if (!host) throw ApiError.notFound("Install job not found");
  if (host.role !== "owner" && host.role !== "admin") {
    throw ApiError.forbidden(
      `Requires admin role on this host (you are ${host.role}).`,
    );
  }

  await manager.cancel(jobId);
  return noContent();
});
