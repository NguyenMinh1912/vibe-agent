import { handler, ok, requireSession } from "@/lib/api";
import { completeOnboarding } from "@/server/auth/onboarding";

export const POST = handler(async (req) => {
  const session = await requireSession(req);
  const state = await completeOnboarding(session.user.id);
  return ok({
    step: state.step,
    completedAt: state.completedAt
      ? state.completedAt.toISOString()
      : null,
  });
});
