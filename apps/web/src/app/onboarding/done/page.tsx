import { redirect } from "next/navigation";

import { DoneCard } from "@/components/features/onboarding/done-card";
import { getCurrentUser } from "@/server/auth";

export default async function OnboardingDonePage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  return (
    <div className="space-y-6">
      <div className="space-y-2">
        <h1 className="text-xl font-semibold tracking-tight">
          You&apos;re all set.
        </h1>
        <p className="text-sm text-muted-foreground">
          Your workspace and first project are ready. From here you can
          create issues and spawn Claude sessions inside isolated worktrees.
        </p>
      </div>
      <DoneCard />
    </div>
  );
}
