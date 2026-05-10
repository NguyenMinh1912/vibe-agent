"use client";

import { Github } from "lucide-react";
import Image from "next/image";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  ApiClientError,
  disconnectProjectGithubRequest,
} from "@/lib/api-client";
import { formatDate } from "@/lib/date-format";
import type { ProjectDTO } from "@/lib/validations/project-schema";

import { SectionCard } from "./section-card";

type Props = {
  project: ProjectDTO;
};

export function IntegrationsSection({ project }: Props) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (searchParams.get("github") !== "connected") return;
    if (project.github.connected && project.github.accountLogin) {
      toast.success(`Connected to GitHub as @${project.github.accountLogin}`);
    } else {
      toast.success("Connected to GitHub");
    }
    const url = new URL(window.location.href);
    url.searchParams.delete("github");
    router.replace(
      url.pathname +
        (url.search ? url.search : "") +
        (url.hash ? url.hash : ""),
    );
  }, [searchParams, project.github, router]);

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
    <SectionCard
      id="integrations"
      title="Integrations"
      description="Connect this project to external services so vibe-agent can act on your behalf."
    >
      <div className="space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div className="space-y-1">
            <h3 className="text-sm font-medium flex items-center gap-2">
              <Github className="size-4" />
              GitHub
            </h3>
            <p className="text-xs text-muted-foreground">
              Allows vibe-agent to open pull requests and read repository
              metadata via the GitHub API.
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
                connected {formatDate(github.connectedAt)}
              </span>
            ) : null}
          </div>
        ) : null}
      </div>
    </SectionCard>
  );
}
