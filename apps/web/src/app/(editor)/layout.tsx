import { redirect } from "next/navigation";
import { Toaster } from "sonner";

import { AuthProvider } from "@/components/features/auth";
import { getCurrentUser } from "@/server/auth";

export default async function EditorLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  return (
    <AuthProvider initialUser={user}>
      <div className="dark vscode-shell flex h-screen w-screen flex-col overflow-hidden bg-[#1e1e1e] text-[#cccccc]">
        {children}
      </div>
      <Toaster theme="dark" richColors position="bottom-right" />
    </AuthProvider>
  );
}
