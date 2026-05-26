import {
  ApiError,
  created,
  handler,
  parseJson,
  requireSession,
} from "@/lib/api";
import { env } from "@/config/env";
import { StartLocalInstallSchema } from "@/lib/validations/install-job-schema";
import { findAccessibleHost } from "@/server/hosts/host.repository";
import { getLocalInstallManager } from "@/server/install";

/**
 * Kick off a local host install. Caller must own/admin the host they
 * pass in `hostId`, and must supply the plaintext `hostKey` returned
 * from `POST /api/v1/hosts` — we never re-derive that here because the
 * DB only stores a bcrypt hash.
 */
export const POST = handler(async (req) => {
  const session = await requireSession(req);
  if (!env.VIBE_ALLOW_LOCAL_INSTALL) {
    throw ApiError.forbidden(
      "Local host install is disabled on this deployment (VIBE_ALLOW_LOCAL_INSTALL=false).",
    );
  }
  const input = await parseJson(req, StartLocalInstallSchema);

  const host = await findAccessibleHost(session.user.id, input.hostId);
  if (!host) throw ApiError.notFound("Host not found");
  if (host.role !== "owner" && host.role !== "admin") {
    throw ApiError.forbidden(
      `Requires admin role on this host (you are ${host.role}).`,
    );
  }

  // The host process needs to know which URL to dial back into. Take
  // it from the request's origin — the operator hitting /hosts is by
  // definition on a URL the host can reach.
  const origin = req.nextUrl.origin;

  const job = await getLocalInstallManager().startJob({
    hostId: host.id,
    method: input.method,
    options: input.options ?? {},
    createdBy: session.user.id,
    hostKey: input.hostKey,
    webUrl: origin,
  });

  return created(job);
});
