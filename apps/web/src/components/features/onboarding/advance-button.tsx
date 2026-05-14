"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import {
  ApiClientError,
  advanceOnboardingStepRequest,
} from "@/lib/api-client";
import type { OnboardingStep } from "@/lib/db/schema/users";

type Props = {
  nextStep: OnboardingStep;
  nextPath: string;
  label?: string;
  variant?: "default" | "secondary" | "outline" | "ghost";
};

export function AdvanceButton({
  nextStep,
  nextPath,
  label = "Continue",
  variant = "default",
}: Props) {
  const router = useRouter();
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleClick() {
    setError(null);
    setSubmitting(true);
    try {
      await advanceOnboardingStepRequest(nextStep);
      router.replace(nextPath);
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
      <Button onClick={handleClick} disabled={submitting} variant={variant}>
        {submitting ? "Loading…" : label}
      </Button>
    </div>
  );
}
