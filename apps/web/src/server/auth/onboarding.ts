import "server-only";

import { eq } from "drizzle-orm";

import { db } from "@/lib/db";
import {
  ONBOARDING_STEPS,
  users,
  type OnboardingStep,
} from "@/lib/db/schema/users";

export { ONBOARDING_STEPS } from "@/lib/db/schema/users";
export type { OnboardingStep } from "@/lib/db/schema/users";

export type OnboardingState = {
  step: OnboardingStep | null;
  completedAt: Date | null;
};

export async function getOnboardingState(
  userId: string,
): Promise<OnboardingState> {
  const [row] = await db
    .select({
      step: users.onboardingStep,
      completedAt: users.onboardingCompletedAt,
    })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);
  if (!row) return { step: null, completedAt: null };
  const step = isOnboardingStep(row.step) ? row.step : null;
  return { step, completedAt: row.completedAt };
}

export async function setOnboardingStep(
  userId: string,
  step: OnboardingStep,
): Promise<OnboardingState> {
  const [row] = await db
    .update(users)
    .set({ onboardingStep: step })
    .where(eq(users.id, userId))
    .returning({
      step: users.onboardingStep,
      completedAt: users.onboardingCompletedAt,
    });
  if (!row) throw new Error("User not found while updating onboarding step");
  return {
    step: isOnboardingStep(row.step) ? row.step : null,
    completedAt: row.completedAt,
  };
}

// Marks the user as fully onboarded; the (app) layout guard then stops
// redirecting them into the wizard. Idempotent: calling on an already
// completed user re-stamps the timestamp.
export async function completeOnboarding(
  userId: string,
): Promise<OnboardingState> {
  const [row] = await db
    .update(users)
    .set({ onboardingStep: "done", onboardingCompletedAt: new Date() })
    .where(eq(users.id, userId))
    .returning({
      step: users.onboardingStep,
      completedAt: users.onboardingCompletedAt,
    });
  if (!row) throw new Error("User not found while completing onboarding");
  return {
    step: isOnboardingStep(row.step) ? row.step : null,
    completedAt: row.completedAt,
  };
}

function isOnboardingStep(value: string | null): value is OnboardingStep {
  return (
    value !== null && (ONBOARDING_STEPS as readonly string[]).includes(value)
  );
}
