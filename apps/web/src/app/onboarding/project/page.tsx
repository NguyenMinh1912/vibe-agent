import { redirect } from "next/navigation";

import { ProjectForm } from "@/components/features/onboarding/project-form";
import { getCurrentUser } from "@/server/auth";

export default async function OnboardingProjectPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  return (
    <div className="space-y-6">
      <div className="space-y-2">
        <h1 className="text-xl font-semibold tracking-tight">
          Create your first project
        </h1>
        <p className="text-sm text-muted-foreground">
          Point us at a local git repository. We&apos;ll keep issues and
          Claude sessions scoped to it.
        </p>
      </div>
      <ProjectForm />
    </div>
  );
}
