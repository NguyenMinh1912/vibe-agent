import type { OnboardingStep } from "@/lib/db/schema/users";

import { apiFetch } from "./fetch";

type OnboardingStepResponse = {
  step: OnboardingStep | null;
  completedAt: string | null;
};

export function advanceOnboardingStepRequest(
  step: OnboardingStep,
): Promise<OnboardingStepResponse> {
  return apiFetch<OnboardingStepResponse>("/api/v1/onboarding/step", {
    method: "POST",
    json: { step },
  });
}

export function completeOnboardingRequest(): Promise<OnboardingStepResponse> {
  return apiFetch<OnboardingStepResponse>("/api/v1/onboarding/complete", {
    method: "POST",
  });
}
