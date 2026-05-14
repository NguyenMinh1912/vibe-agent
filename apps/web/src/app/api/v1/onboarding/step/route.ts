import { z } from "zod";

import { handler, ok, parseJson, requireSession } from "@/lib/api";
import { ONBOARDING_STEPS } from "@/lib/db/schema/users";
import { setOnboardingStep } from "@/server/auth/onboarding";

const AdvanceStepSchema = z.object({
  step: z.enum(ONBOARDING_STEPS),
});

export const POST = handler(async (req) => {
  const session = await requireSession(req);
  const { step } = await parseJson(req, AdvanceStepSchema);
  const state = await setOnboardingStep(session.user.id, step);
  return ok({
    step: state.step,
    completedAt: state.completedAt
      ? state.completedAt.toISOString()
      : null,
  });
});
