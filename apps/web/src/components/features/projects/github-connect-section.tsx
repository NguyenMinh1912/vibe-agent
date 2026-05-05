"use client";

import { Github } from "lucide-react";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  ApiClientError,
  disconnectProjectGithubRequest,
} from "@/lib/api-client";
import type { ProjectDTO } from "@/lib/validations/project-schema";

type Props = {
  project: ProjectDTO;
};

export function GithubConnectSection({ project }: Props) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);

  function handleConnect() {
    window.location.assign(`/api/v1/projects/${project.id}/github/connect`);
  }

  async function handleDisconnect() {
    if (busy) return;
    setBusy(true);
    try {
      await disconnectProjectGithubRequest(project.id);
      toast.success("Disconnected from GitHub");
      router.refresh();
    } catch (err) {
      toast.error(
        err instanceof ApiClientError ? err.message : "Failed to disconnect",
      );
    } finally {
      setBusy(false);
    }
  }

  const { github } = project;

  return (
    <div className="rounded-lg border p-4 space-y-3">
      <div className="flex items-start justify-between gap-3">
        <div className="space-y-1">
          <h2 className="text-sm font-semibold flex items-center gap-2">
            <Github className="size-4" />
            GitHub
          </h2>
          <p className="text-xs text-muted-foreground">
            Connect this project to a GitHub account so vibe-agent can act on
            your behalf via the GitHub API.
          </p>
        </div>
        {github.connected ? (
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={handleDisconnect}
            disabled={busy}
          >
            {busy ? "Disconnecting…" : "Disconnect"}
          </Button>
        ) : (
          <Button type="button" size="sm" onClick={handleConnect}>
            <Github className="size-4" />
            Connect GitHub
          </Button>
        )}
      </div>

      {github.connected && github.accountLogin ? (
        <div className="flex items-center gap-2 rounded-md border bg-muted/30 px-3 py-2">
          <Image
            src={`https://github.com/${github.accountLogin}.png?size=40`}
            alt=""
            width={20}
            height={20}
            className="rounded-full"
            unoptimized
          />
          <span className="text-sm font-medium">@{github.accountLogin}</span>
          {github.accountType === "Organization" ? (
            <span className="text-xs text-muted-foreground">(Org)</span>
          ) : null}
          {github.connectedAt ? (
            <span className="ml-auto text-xs text-muted-foreground">
              connected {new Date(github.connectedAt).toLocaleDateString()}
            </span>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
