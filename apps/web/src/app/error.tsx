"use client";

import { AlertTriangle, RefreshCw } from "lucide-react";
import { useEffect } from "react";

import { Button } from "@/components/ui/button";

// Root-level error boundary. Catches anything thrown in the page tree
// outside the (app) shell — onboarding, auth, marketing, etc. The
// (app) group has its own boundary that preserves the sidebar/header
// so a panel error doesn't blank the whole window.

export default function RootError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    // Surface the failure in the browser console with the digest so it
    // can be matched against server logs. We deliberately don't echo
    // the message to the user — the server-side message is already in
    // their toast/inline UI for handled errors; only render-time errors
    // reach this boundary, and those are usually bugs.
    if (process.env.NODE_ENV !== "production") {
      // eslint-disable-next-line no-console
      console.error("Root error boundary caught:", error);
    }
  }, [error]);

  return (
    <div className="flex min-h-screen items-center justify-center p-6">
      <div className="max-w-md space-y-4 text-center">
        <div className="mx-auto flex size-12 items-center justify-center rounded-full bg-destructive/10 text-destructive">
          <AlertTriangle className="size-6" aria-hidden />
        </div>
        <h1 className="text-xl font-semibold">Something went wrong</h1>
        <p className="text-sm text-muted-foreground">
          The page failed to render. You can try again, or reload if the
          problem persists.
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
