import { redirect } from "next/navigation";

import { AdvanceButton } from "@/components/features/onboarding/advance-button";
import { getCurrentUser } from "@/server/auth";

export default async function OnboardingWelcomePage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  return (
    <div className="space-y-6">
      <div className="space-y-2">
        <h1 className="text-xl font-semibold tracking-tight">
          Welcome, {user.name.split(" ")[0]}.
        </h1>
        <p className="text-sm text-muted-foreground">
          Let&apos;s get your workspace set up. It takes about a minute —
          name your workspace, point it at a repository, and you&apos;re
          ready to start.
        </p>
      </div>
      <AdvanceButton nextStep="profile" nextPath="/onboarding/profile" label="Get started" />
    </div>
  );
}
