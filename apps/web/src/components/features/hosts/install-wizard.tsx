"use client";

import { CheckCircle2, Loader2, ServerCog, XCircle } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  ApiClientError,
  cancelLocalInstallRequest,
  getInstallCapabilitiesRequest,
  installJobStreamUrl,
  startLocalInstallRequest,
} from "@/lib/api-client";
import type {
  InstallCapabilitiesDTO,
  InstallJobDTO,
  InstallJobStatus,
  InstallLogStream,
  InstallMethod,
  InstallMethodCapability,
} from "@/lib/validations/install-job-schema";

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  hostId: string;
  hostName: string;
  /** Plaintext API key freshly minted on host create. */
  hostKey: string;
};

type LogLine = {
  stream: InstallLogStream;
  data: string;
  timestamp: string;
};

const METHOD_LABEL: Record<InstallMethod, string> = {
  process: "Run as a child process",
  service: "Install as a system service",
  docker: "Run in a Docker container",
};

const METHOD_HINT: Record<InstallMethod, string> = {
  process:
    "Quickest to start. The host runs as a child of this web app and shuts down when the web app restarts.",
  service:
    "Installs a systemd unit (Linux) or launchd agent (macOS) so the host survives reboots.",
  docker:
    "Pulls/runs the vibe-agent:host container image with the WS key already wired up.",
};

const REASON_COPY: Record<string, string> = {
  docker_not_installed: "Docker is not on PATH.",
  docker_daemon_unreachable:
    "Docker is installed but the daemon isn't responding (start Docker Desktop or /var/run/docker.sock).",
  systemd_not_present: "systemd isn't available on this machine.",
  launchd_not_present: "launchd isn't available on this machine.",
  running_inside_container:
    "The web app is running inside a container — it can't install onto the real host from here.",
  unsupported_platform: "Not supported on this platform.",
};

export function InstallWizard({
  open,
  onOpenChange,
  hostId,
  hostName,
  hostKey,
}: Props) {
  const [capabilities, setCapabilities] =
    useState<InstallCapabilitiesDTO | null>(null);
  const [capError, setCapError] = useState<string | null>(null);
  const [method, setMethod] = useState<InstallMethod | null>(null);
  const [starting, setStarting] = useState(false);
  const [startError, setStartError] = useState<string | null>(null);
  const [job, setJob] = useState<InstallJobDTO | null>(null);
  const [logs, setLogs] = useState<LogLine[]>([]);
  const [status, setStatus] = useState<InstallJobStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  const logRef = useRef<HTMLDivElement | null>(null);

  // Probe capabilities once the dialog opens. We keep this client-side
  // so the dialog renders the wizard before the network round-trip.
  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    getInstallCapabilitiesRequest()
      .then((cap) => {
        if (cancelled) return;
        setCapabilities(cap);
        // Pre-select the first available method so the primary button
        // works immediately for the common case.
        const first = cap.methods.find((m) => m.available);
        if (first) setMethod(first.method);
      })
      .catch((err) => {
        if (cancelled) return;
        setCapError(
          err instanceof ApiClientError
            ? err.message
            : "Failed to probe install capabilities",
        );
      });
    return () => {
      cancelled = true;
    };
  }, [open]);

  // Stream job logs once the install has started.
  useEffect(() => {
    if (!job) return;
    const url = installJobStreamUrl(job.id);
    const source = new EventSource(url, { withCredentials: true });
    source.addEventListener("log", (ev) => {
      try {
        const parsed = JSON.parse((ev as MessageEvent).data) as {
          stream: InstallLogStream;
          data: string;
          timestamp: string;
        };
        setLogs((prev) => [...prev, parsed]);
      } catch {
        // ignore malformed frame
      }
    });
    source.addEventListener("status", (ev) => {
      try {
        const parsed = JSON.parse((ev as MessageEvent).data) as {
          status: InstallJobStatus;
          error: string | null;
        };
        setStatus(parsed.status);
        if (parsed.error) setError(parsed.error);
        if (isTerminal(parsed.status)) {
          source.close();
        }
      } catch {
        // ignore
      }
    });
    source.onerror = () => {
      // EventSource auto-reconnects, but if the route closed cleanly
      // we want to stop trying.
      if (status && isTerminal(status)) source.close();
    };
    return () => source.close();
  }, [job, status]);

  // Auto-scroll the log pane on new lines.
  useEffect(() => {
    const el = logRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [logs.length]);

  function handleOpenChange(next: boolean) {
    if (starting) return;
    if (job && status && !isTerminal(status)) {
      // Job still running — confirm via the cancel control rather
      // than silently dropping the stream.
      return;
    }
    if (!next) {
      // Reset so re-opening starts fresh.
      setMethod(null);
      setJob(null);
      setLogs([]);
      setStatus(null);
      setError(null);
      setStartError(null);
    }
    onOpenChange(next);
  }

  async function startInstall() {
    if (!method) return;
    setStarting(true);
    setStartError(null);
    try {
      const result = await startLocalInstallRequest({
        hostId,
        method,
        hostKey,
        options: {},
      });
      setJob(result);
      setStatus(result.status);
    } catch (err) {
      setStartError(
        err instanceof ApiClientError
          ? err.message
          : "Failed to start install job",
      );
    } finally {
      setStarting(false);
    }
  }

  async function cancelInstall() {
    if (!job) return;
    try {
      await cancelLocalInstallRequest(job.id);
    } catch {
      // Cancel is best-effort; manager records cancellation locally
      // and the stream will eventually echo the status.
    }
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>Install host on this server</DialogTitle>
          <DialogDescription>
            Install <span className="font-medium">{hostName}</span> on the
            machine running this web app. We&apos;ll spawn the agent with the
            freshly-minted API key baked in.
          </DialogDescription>
        </DialogHeader>

        {!job ? (
          <MethodPicker
            capabilities={capabilities}
            capError={capError}
            method={method}
            onMethodChange={setMethod}
          />
        ) : (
          <ProgressPanel
            logs={logs}
            logRef={logRef}
            status={status}
            error={error}
          />
        )}

        {startError ? (
          <p className="text-sm text-destructive" role="alert">
            {startError}
          </p>
        ) : null}

        <DialogFooter>
          {!job ? (
            <>
              <Button
                type="button"
                variant="ghost"
                onClick={() => handleOpenChange(false)}
                disabled={starting}
              >
                Cancel
              </Button>
              <Button
                type="button"
                onClick={startInstall}
                disabled={!method || starting}
              >
                {starting ? (
                  <>
                    <Loader2 className="size-4 animate-spin" />
                    Starting…
                  </>
                ) : (
                  <>
                    <ServerCog className="size-4" />
                    Install
                  </>
                )}
              </Button>
            </>
          ) : status && isTerminal(status) ? (
            <Button type="button" onClick={() => handleOpenChange(false)}>
              {status === "succeeded" ? "Done" : "Close"}
            </Button>
          ) : (
            <Button
              type="button"
              variant="ghost"
              onClick={cancelInstall}
            >
              Cancel install
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function MethodPicker({
  capabilities,
  capError,
  method,
  onMethodChange,
}: {
  capabilities: InstallCapabilitiesDTO | null;
  capError: string | null;
  method: InstallMethod | null;
  onMethodChange: (m: InstallMethod) => void;
}) {
  if (capError) {
    return (
      <p className="text-sm text-destructive" role="alert">
        {capError}
      </p>
    );
  }
  if (!capabilities) {
    return (
      <div className="flex items-center gap-2 py-6 text-sm text-muted-foreground">
        <Loader2 className="size-4 animate-spin" />
        Probing install capabilities…
      </div>
    );
  }

  return (
    <div className="space-y-2">
      {capabilities.methods.map((cap) => (
        <MethodOption
          key={cap.method}
          capability={cap}
          selected={method === cap.method}
          onSelect={() => cap.available && onMethodChange(cap.method)}
        />
      ))}
      <p className="text-xs text-muted-foreground">
        Platform: <span className="font-mono">{capabilities.platform}</span>
        {capabilities.inContainer ? " · running inside a container" : null}
      </p>
    </div>
  );
}

function MethodOption({
  capability,
  selected,
  onSelect,
}: {
  capability: InstallMethodCapability;
  selected: boolean;
  onSelect: () => void;
}) {
  const disabled = !capability.available;
  return (
    <button
      type="button"
      onClick={onSelect}
      disabled={disabled}
      className={
        "w-full rounded-md border p-3 text-left transition-colors " +
        (disabled
          ? "cursor-not-allowed border-border/40 bg-muted/20 opacity-60"
          : selected
            ? "border-primary bg-primary/5"
            : "border-border/60 hover:border-border")
      }
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-sm font-medium">
          {METHOD_LABEL[capability.method]}
        </span>
        {capability.detail ? (
          <Badge variant="secondary" className="font-mono text-[10px]">
            {capability.detail}
          </Badge>
        ) : null}
      </div>
      <p className="mt-1 text-xs text-muted-foreground">
        {disabled
          ? (REASON_COPY[capability.reason] ?? "Not available.")
          : METHOD_HINT[capability.method]}
      </p>
    </button>
  );
}

function ProgressPanel({
  logs,
  logRef,
  status,
  error,
}: {
  logs: LogLine[];
  logRef: React.RefObject<HTMLDivElement | null>;
  status: InstallJobStatus | null;
  error: string | null;
}) {
  return (
    <div className="space-y-3">
      <StatusBadge status={status} />
      <div
        ref={logRef}
        className="h-72 overflow-y-auto rounded-md border border-border/60 bg-muted/30 p-3 font-mono text-xs leading-relaxed"
      >
        {logs.length === 0 ? (
          <span className="text-muted-foreground">Waiting for output…</span>
        ) : (
          logs.map((line, i) => (
            <div
              key={i}
              className={
                line.stream === "stderr"
                  ? "text-destructive"
                  : line.stream === "system"
                    ? "text-muted-foreground"
                    : undefined
              }
            >
              {line.data.replace(/\n$/, "")}
            </div>
          ))
        )}
      </div>
      {error ? (
        <p className="text-sm text-destructive" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}

function StatusBadge({ status }: { status: InstallJobStatus | null }) {
  if (!status) return null;
  if (status === "running" || status === "pending") {
    return (
      <Badge variant="secondary" className="gap-1">
        <Loader2 className="size-3 animate-spin" />
        Running
      </Badge>
    );
  }
  if (status === "succeeded") {
    return (
      <Badge className="gap-1 bg-emerald-500/15 text-emerald-700 hover:bg-emerald-500/15 dark:text-emerald-300">
        <CheckCircle2 className="size-3" />
        Connected
      </Badge>
    );
  }
  return (
    <Badge variant="destructive" className="gap-1">
      <XCircle className="size-3" />
      {status === "cancelled" ? "Cancelled" : "Failed"}
    </Badge>
  );
}

function isTerminal(status: InstallJobStatus): boolean {
  return status === "succeeded" || status === "failed" || status === "cancelled";
}
