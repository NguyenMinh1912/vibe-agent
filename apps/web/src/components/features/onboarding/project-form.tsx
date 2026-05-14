"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  ApiClientError,
  advanceOnboardingStepRequest,
  createProjectRequest,
} from "@/lib/api-client";
import { CreateProjectSchema } from "@/lib/validations/project-schema";

export function ProjectForm() {
  const router = useRouter();
  const [name, setName] = useState("");
  const [repoPath, setRepoPath] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);

    const parsed = CreateProjectSchema.safeParse({ name, repoPath });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? "Invalid input");
      return;
    }

    setSubmitting(true);
    try {
      await createProjectRequest(parsed.data);
      await advanceOnboardingStepRequest("done");
      router.replace("/onboarding/done");
      router.refresh();
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : "Something went wrong",
      );
      setSubmitting(false);
    }
  }

  return (
    <form className="space-y-4" onSubmit={handleSubmit} noValidate>
      <div className="space-y-2">
        <Label htmlFor="project-name">Project name</Label>
        <Input
          id="project-name"
          type="text"
          placeholder="My app"
          value={name}
          onChange={(e) => setName(e.target.value)}
          required
        />
      </div>
      <div className="space-y-2">
        <Label htmlFor="repo-path">Repository path</Label>
        <Input
          id="repo-path"
          type="text"
          placeholder="/Users/me/code/my-app"
          value={repoPath}
          onChange={(e) => setRepoPath(e.target.value)}
          required
        />
        <p className="text-xs text-muted-foreground">
          Absolute path to a local git repo. We&apos;ll spin up isolated
          worktrees under <code>&lt;repo&gt;.worktrees/</code> as you create
          issues.
        </p>
      </div>
      {error ? (
        <p className="text-sm text-destructive" role="alert">
          {error}
        </p>
      ) : null}
      <Button type="submit" disabled={submitting}>
        {submitting ? "Creating…" : "Create project"}
      </Button>
    </form>
  );
}
