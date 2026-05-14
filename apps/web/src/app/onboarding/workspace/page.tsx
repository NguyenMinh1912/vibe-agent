import { redirect } from "next/navigation";

import { WorkspaceForm } from "@/components/features/onboarding/workspace-form";
import { ApiError } from "@/lib/api";
import { getCurrentUser } from "@/server/auth";
import { resolveDefaultOrganizationId } from "@/server/auth/access";
import { getOrganizationById } from "@/server/organizations/service";

export default async function OnboardingWorkspacePage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  let orgId: string;
  try {
    orgId = await resolveDefaultOrganizationId(user.id);
  } catch (err) {
    if (err instanceof ApiError && err.code === "FORBIDDEN") {
      // Shouldn't happen post-VIBE-167 since registerUser provisions an
      // org; bail to /home where the (app) layout can surface the real
      // problem.
      redirect("/home");
    }
    throw err;
  }
  const org = await getOrganizationById(orgId);
  if (!org) redirect("/home");

  return (
    <div className="space-y-6">
      <div className="space-y-2">
        <h1 className="text-xl font-semibold tracking-tight">
          Name your workspace
        </h1>
        <p className="text-sm text-muted-foreground">
          Your workspace is where your projects and teammates live. You can
          rename it any time.
        </p>
      </div>
      <WorkspaceForm
        organizationId={org.id}
        initialName={org.name}
        initialSlug={org.slug}
      />
    </div>
  );
}
