import { Card } from "@/components/ui/card";

import { SignOutButton } from "./sign-out-button";
import { StepRail } from "./step-rail";

export function OnboardingShell({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-screen flex-col bg-muted/30">
      <header className="flex items-center justify-between border-b border-border bg-background px-6 py-3">
        <span className="text-sm font-semibold tracking-tight">vibe</span>
        <SignOutButton />
      </header>
      <div className="mx-auto flex w-full max-w-4xl flex-1 flex-col gap-6 px-6 py-10 sm:flex-row">
        <aside className="sm:w-48 sm:shrink-0">
          <StepRail />
        </aside>
        <main className="flex-1">
          <Card className="p-6 sm:p-8">{children}</Card>
        </main>
      </div>
    </div>
  );
}
