import { redirect } from "next/navigation";

import { AuthProvider } from "@/components/features/auth";
import { OnboardingShell } from "@/components/features/onboarding/onboarding-shell";
import { ThemedToaster } from "@/components/layout/themed-toaster";
import { getCurrentUser } from "@/server/auth";

export default async function OnboardingLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (user.onboardingCompletedAt) redirect("/home");

  return (
    <AuthProvider initialUser={user}>
      <OnboardingShell>{children}</OnboardingShell>
      <ThemedToaster />
    </AuthProvider>
  );
}
