"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import {
  ApiClientError,
  completeOnboardingRequest,
} from "@/lib/api-client";

export function DoneCard() {
  const router = useRouter();
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleGo() {
    setError(null);
    setSubmitting(true);
    try {
      await completeOnboardingRequest();
      router.replace("/home");
      router.refresh();
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : "Something went wrong",
      );
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-2">
      {error ? (
        <p className="text-sm text-destructive" role="alert">
          {error}
        </p>
      ) : null}
      <Button onClick={handleGo} disabled={submitting}>
        {submitting ? "Loading…" : "Go to home"}
      </Button>
    </div>
  );
}
