import { redirect } from "next/navigation";

import { AuthProvider } from "@/components/features/auth";
import { env } from "@/config/env";
import { GlobalTerminalPanel } from "@/components/features/terminal/global-terminal-panel";
import { GlobalTerminalProvider } from "@/components/features/terminal/global-terminal-provider";
import { AppHeader } from "@/components/layout/app-header";
import { AppSidebar } from "@/components/layout/app-sidebar";
import { GlobalShortcuts } from "@/components/layout/global-shortcuts";
import { KeyboardShortcutsProvider } from "@/components/layout/keyboard-shortcuts-provider";
import { SidebarProvider } from "@/components/layout/sidebar-provider";
import { ThemedToaster } from "@/components/layout/themed-toaster";
import { getCurrentUser } from "@/server/auth";
import { getAccessibleProjectIds } from "@/server/auth/access";
import { listHostsForUser } from "@/server/hosts";
import { listProjects } from "@/server/projects";

export default async function AppLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (!user.onboardingCompletedAt) redirect("/onboarding");

  const scope = await getAccessibleProjectIds(user.id, user.role);
  const [{ items: projects }, hosts] = await Promise.all([
    listProjects({ page: 1, pageSize: 50 }, scope),
    listHostsForUser(user.id),
  ]);

  return (
    <AuthProvider
      initialUser={user}
      inProcessHostMode={env.VIBE_IN_PROCESS_HOST}
    >
      <KeyboardShortcutsProvider>
        <SidebarProvider>
          <GlobalTerminalProvider>
            <GlobalShortcuts />
            <div className="flex h-screen overflow-hidden">
              <AppSidebar
                projects={projects}
                hosts={hosts}
                activeHostId={user.activeHostId}
              />
              <div className="flex min-w-0 flex-1 flex-col">
                <AppHeader
                  projects={projects}
                  hosts={hosts}
                  activeHostId={user.activeHostId}
                />
                <main className="flex min-h-0 flex-1 flex-col overflow-y-auto">
                  {children}
                </main>
              </div>
            </div>
            <GlobalTerminalPanel />
            <ThemedToaster />
          </GlobalTerminalProvider>
        </SidebarProvider>
      </KeyboardShortcutsProvider>
    </AuthProvider>
  );
}
