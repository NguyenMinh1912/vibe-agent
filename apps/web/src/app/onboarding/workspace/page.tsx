import { redirect } from "next/navigation";

import { WorkspaceForm } from "@/components/features/onboarding/workspace-form";
import { ApiError } from "@/lib/api";
import { getCurrentUser } from "@/server/auth";
import { resolveDefaultOrganizationId } from "@/server/auth/access";
import { provisionDefaultOrganization } from "@/server/auth/auth.service";
import { getOrganizationById } from "@/server/organizations/service";

export default async function OnboardingWorkspacePage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  // Resolve (and self-heal) the user's default org. The earlier
  // implementation redirected to /home when no org was found, but the
  // (app) layout bounces uncompleted users back to /onboarding, which
  // routes them straight back here — an infinite redirect (VIBE-237).
  // Provision a fresh org instead so the wizard can always render.
  let orgId: string;
  try {
    orgId = await resolveDefaultOrganizationId(user.id);
  } catch (err) {
    if (err instanceof ApiError && err.code === "FORBIDDEN") {
      orgId = await provisionDefaultOrganization({
        userId: user.id,
        name: user.name,
      });
    } else {
      throw err;
    }
  }
  let org = await getOrganizationById(orgId);
  if (!org) {
    orgId = await provisionDefaultOrganization({
      userId: user.id,
      name: user.name,
    });
    org = await getOrganizationById(orgId);
    if (!org) throw new Error("Failed to provision onboarding organization");
  }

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
