"use client";

import { AlertTriangle, RefreshCw } from "lucide-react";
import { useEffect } from "react";

import { Button } from "@/components/ui/button";

// Error boundary scoped to the authed shell. Wrapping it here (rather
// than relying solely on the root error.tsx) means a panel failure
// keeps the sidebar / header chrome intact — the user still sees their
// project list and can navigate elsewhere instead of getting bounced
// to a full-page error.

export default function AppError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    if (process.env.NODE_ENV !== "production") {
      // eslint-disable-next-line no-console
      console.error("App error boundary caught:", error);
    }
  }, [error]);

  return (
    <div className="flex flex-1 items-center justify-center p-6">
      <div className="max-w-md space-y-4 text-center">
        <div className="mx-auto flex size-12 items-center justify-center rounded-full bg-destructive/10 text-destructive">
          <AlertTriangle className="size-6" aria-hidden />
        </div>
        <h2 className="text-lg font-semibold">This view crashed</h2>
        <p className="text-sm text-muted-foreground">
          Something went wrong while rendering this page. Your data and
          running sessions are unaffected.
        </p>
        {error.digest ? (
          <p className="text-xs text-muted-foreground">
            Reference: <code>{error.digest}</code>
          </p>
        ) : null}
        <div className="flex justify-center gap-2">
          <Button onClick={reset} variant="default">
            <RefreshCw className="mr-1 size-4" aria-hidden />
            Try again
          </Button>
        </div>
      </div>
    </div>
  );
}
