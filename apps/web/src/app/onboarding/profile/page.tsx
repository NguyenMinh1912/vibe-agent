import { redirect } from "next/navigation";

import { AdvanceButton } from "@/components/features/onboarding/advance-button";
import { getCurrentUser } from "@/server/auth";

export default async function OnboardingProfilePage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  return (
    <div className="space-y-6">
      <div className="space-y-2">
        <h1 className="text-xl font-semibold tracking-tight">Your profile</h1>
        <p className="text-sm text-muted-foreground">
          We&apos;ll use this on issues, comments, and the activity feed.
          You can change it later in account settings.
        </p>
      </div>
      <dl className="grid gap-4 text-sm sm:grid-cols-2">
        <div>
          <dt className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
            Name
          </dt>
          <dd className="mt-1 font-medium">{user.name}</dd>
        </div>
        <div>
          <dt className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
            Email
          </dt>
          <dd className="mt-1 font-medium">{user.email}</dd>
        </div>
      </dl>
      <AdvanceButton nextStep="workspace" nextPath="/onboarding/workspace" label="Looks right" />
    </div>
  );
}
