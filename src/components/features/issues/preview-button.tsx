"use client";

import { Loader2, Play, Square } from "lucide-react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import {
  ApiClientError,
  getActivePreviewRequest,
  startPreviewRequest,
  stopPreviewRequest,
  updateProjectRequest,
} from "@/lib/api-client";
import type { ProjectDTO } from "@/lib/validations/project-schema";

type Props = {
  issueId: string;
  project: ProjectDTO;
};

export function PreviewButton({ issueId, project }: Props) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const previewScript = project.previewScript ?? "";
  const [active, setActive] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [configOpen, setConfigOpen] = useState(false);
  const [scriptDraft, setScriptDraft] = useState("");
  const [savingScript, setSavingScript] = useState(false);
  const [configError, setConfigError] = useState<string | null>(null);

  function selectSession(id: string) {
    const params = new URLSearchParams(searchParams.toString());
    params.set("session", id);
    router.replace(`${pathname}?${params.toString()}`, { scroll: false });
  }

  function notifySessionsChanged() {
    if (typeof window === "undefined") return;
    window.dispatchEvent(
      new CustomEvent("vibe:sessions-changed", { detail: { issueId } }),
    );
  }

  useEffect(() => {
    let cancelled = false;
    getActivePreviewRequest(issueId)
      .then((session) => {
        if (!cancelled) setActive(Boolean(session));
      })
      .catch(() => {
        // Best-effort; ignore initial probe failures.
      });
    return () => {
      cancelled = true;
    };
  }, [issueId]);

  async function startPreview() {
    setBusy(true);
    setError(null);
    try {
      const session = await startPreviewRequest(issueId);
      setActive(true);
      notifySessionsChanged();
      selectSession(session.id);
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : "Failed to start preview",
      );
    } finally {
      setBusy(false);
    }
  }

  async function stopPreview() {
    setBusy(true);
    setError(null);
    try {
      await stopPreviewRequest(issueId);
      setActive(false);
      notifySessionsChanged();
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : "Failed to stop preview",
      );
    } finally {
      setBusy(false);
    }
  }

  function handleClick() {
    if (busy) return;
    if (!previewScript.trim()) {
      setScriptDraft(previewScript);
      setConfigError(null);
      setConfigOpen(true);
      return;
    }
    if (active) {
      void stopPreview();
    } else {
      void startPreview();
    }
  }

  async function handleSaveScript(e: FormEvent) {
    e.preventDefault();
    const trimmed = scriptDraft.trim();
    if (!trimmed) {
      setConfigError("Preview script is required");
      return;
    }
    setSavingScript(true);
    setConfigError(null);
    try {
      await updateProjectRequest(project.id, {
        previewScript: trimmed,
      });
      setConfigOpen(false);
      router.refresh();
      // Auto-start the preview now that a script is configured.
      await startPreview();
    } catch (err) {
      setConfigError(
        err instanceof ApiClientError ? err.message : "Failed to save",
      );
    } finally {
      setSavingScript(false);
    }
  }

  const tooltipText = error
    ? error
    : !previewScript.trim()
      ? "Configure preview script"
      : active
        ? "Stop preview"
        : "Run preview";

  return (
    <>
      <TooltipProvider delayDuration={200}>
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              onClick={handleClick}
              disabled={busy}
              aria-label={tooltipText}
              aria-pressed={active}
            >
              {busy ? (
                <Loader2 className="size-4 animate-spin" />
              ) : active ? (
                <Square className="size-4 fill-current" />
              ) : (
                <Play className="size-4 fill-current" />
              )}
            </Button>
          </TooltipTrigger>
          <TooltipContent side="bottom">{tooltipText}</TooltipContent>
        </Tooltip>
      </TooltipProvider>

      <Dialog
        open={configOpen}
        onOpenChange={(next) => {
          if (savingScript) return;
          setConfigOpen(next);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Configure preview script</DialogTitle>
            <DialogDescription>
              This command runs in a fresh worktree session whenever you
              start a preview for an issue in {project.name}.
            </DialogDescription>
          </DialogHeader>
          <form className="space-y-4" onSubmit={handleSaveScript} noValidate>
            <div className="space-y-2">
              <Label htmlFor="preview-script-input">Preview script</Label>
              <Input
                id="preview-script-input"
                autoFocus
                placeholder="pnpm dev"
                value={scriptDraft}
                onChange={(e) => setScriptDraft(e.target.value)}
                maxLength={2048}
                spellCheck={false}
                autoComplete="off"
                disabled={savingScript}
              />
              <p className="text-xs text-muted-foreground">
                Saved on the project. You can edit it later in project
                settings.
              </p>
            </div>
            {configError ? (
              <p className="text-sm text-destructive" role="alert">
                {configError}
              </p>
            ) : null}
            <DialogFooter>
              <Button
                type="button"
                variant="ghost"
                onClick={() => setConfigOpen(false)}
                disabled={savingScript}
              >
                Cancel
              </Button>
              <Button type="submit" disabled={savingScript}>
                {savingScript ? "Saving…" : "Save and run"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
