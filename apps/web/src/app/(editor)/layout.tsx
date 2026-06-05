import { redirect } from "next/navigation";

import { AuthProvider } from "@/components/features/auth";
import { env } from "@/config/env";
import { ThemedToaster } from "@/components/layout/themed-toaster";
import { getCurrentUser } from "@/server/auth";

export default async function EditorLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  return (
    <AuthProvider
      initialUser={user}
      inProcessHostMode={env.VIBE_IN_PROCESS_HOST}
    >
      <div className="vscode-shell flex h-screen w-screen flex-col overflow-hidden bg-background text-foreground">
        {children}
      </div>
      <ThemedToaster />
    </AuthProvider>
  );
}
