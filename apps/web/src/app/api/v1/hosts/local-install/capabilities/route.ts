import { ApiError, handler, ok, requireSession } from "@/lib/api";
import { env } from "@/config/env";
import { probeInstallCapabilities } from "@/server/install";

export const GET = handler(async (req) => {
  // Any authenticated user can probe. The probe doesn't expose
  // anything sensitive — just whether docker / systemd is on PATH —
  // and the UI needs it to render the wizard regardless of which host
  // the user later picks.
  await requireSession(req);
  if (!env.VIBE_ALLOW_LOCAL_INSTALL) {
    throw ApiError.forbidden(
      "Local host install is disabled on this deployment (VIBE_ALLOW_LOCAL_INSTALL=false).",
    );
  }
  const capabilities = await probeInstallCapabilities();
  return ok(capabilities);
});
