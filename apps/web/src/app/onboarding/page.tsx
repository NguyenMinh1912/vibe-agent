import { redirect } from "next/navigation";

import type { OnboardingStep } from "@/lib/db/schema/users";
import { getCurrentUser } from "@/server/auth";

const STEP_TO_PATH: Record<OnboardingStep, string> = {
  welcome: "/onboarding/welcome",
  profile: "/onboarding/profile",
  workspace: "/onboarding/workspace",
  project: "/onboarding/project",
  done: "/onboarding/done",
};

function pathForStep(step: string | null): string {
  if (step && step in STEP_TO_PATH) {
    return STEP_TO_PATH[step as OnboardingStep];
  }
  return STEP_TO_PATH.welcome;
}

export default async function OnboardingRoot() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  redirect(pathForStep(user.onboardingStep));
}
