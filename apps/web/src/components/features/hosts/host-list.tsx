"use client";

import {
  KeyRound,
  MoreHorizontal,
  Server,
  Trash2,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";

import {
  Card,
  CardDescription,
  CardHeader,
  CardTitle,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui";
import { ApiClientError, rotateHostTokenRequest } from "@/lib/api-client";
import { cn } from "@/lib/utils";
import type {
  CreatedHostKeyDTO,
  HostDTO,
} from "@/lib/validations/host-schema";

import { DeleteHostDialog } from "./delete-host-dialog";
import { HostKeyModal } from "./host-key-modal";

const STATUS_LABEL: Record<HostDTO["status"], string> = {
  awaiting_connection: "Awaiting connection",
  connected: "Connected",
  disconnected: "Disconnected",
};

const STATUS_DOT: Record<HostDTO["status"], string> = {
  awaiting_connection: "bg-amber-500",
  connected: "bg-emerald-500",
  disconnected: "bg-muted-foreground/60",
};

const ROLE_LABEL: Record<HostDTO["role"], string> = {
  owner: "Owner",
  admin: "Admin",
  member: "Member",
};

const relativeTime = new Intl.RelativeTimeFormat(undefined, { style: "short" });

function formatLastSeen(value: string | null): string | null {
  if (!value) return null;
  const ts = new Date(value).getTime();
  if (!Number.isFinite(ts)) return null;
  const diffMs = ts - Date.now();
  const absSec = Math.round(Math.abs(diffMs) / 1000);
  if (absSec < 60) return relativeTime.format(Math.round(diffMs / 1000), "second");
  if (absSec < 3600)
    return relativeTime.format(Math.round(diffMs / 60_000), "minute");
  if (absSec < 86_400)
    return relativeTime.format(Math.round(diffMs / 3_600_000), "hour");
  return relativeTime.format(Math.round(diffMs / 86_400_000), "day");
}

export function HostList({ hosts }: { hosts: HostDTO[] }) {
  const router = useRouter();
  const [pendingDelete, setPendingDelete] = useState<HostDTO | null>(null);
  const [rotatedKey, setRotatedKey] = useState<CreatedHostKeyDTO | null>(null);
  const [rotating, setRotating] = useState<string | null>(null);
  const [rotateError, setRotateError] = useState<string | null>(null);

  async function rotate(host: HostDTO) {
    if (rotating) return;
    setRotateError(null);
    setRotating(host.id);
    try {
      const result = await rotateHostTokenRequest(host.id);
      setRotatedKey(result);
      router.refresh();
    } catch (err) {
      setRotateError(
        err instanceof ApiClientError
          ? err.message
          : "Failed to rotate key",
      );
    } finally {
      setRotating(null);
    }
  }

  return (
    <>
      {rotateError ? (
        <p className="text-sm text-destructive" role="alert">
          {rotateError}
        </p>
      ) : null}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {hosts.map((host) => {
          const canRotate = host.role !== "member";
          const canDelete = host.role === "owner";
          const lastSeen = formatLastSeen(host.lastSeenAt);
          return (
            <Card key={host.id} className="group relative h-full">
              <CardHeader>
                <div className="flex items-start gap-2">
                  <Server className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
                  <CardTitle className="truncate text-base">
                    {host.name}
                  </CardTitle>
                  <div className="ml-auto shrink-0">
                    <DropdownMenu>
                      <DropdownMenuTrigger
                        aria-label={`Actions for ${host.name}`}
                        className={cn(
                          "flex size-6 items-center justify-center rounded-md text-muted-foreground transition-colors",
                          "hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                          "opacity-0 group-hover:opacity-100 focus-visible:opacity-100 data-[state=open]:opacity-100",
                        )}
                      >
                        <MoreHorizontal className="size-4" />
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        <DropdownMenuItem
                          disabled={!canRotate || rotating === host.id}
                          onSelect={() => {
                            void rotate(host);
                          }}
                        >
                          <KeyRound className="size-3.5" />
                          <span>
                            {rotating === host.id ? "Rotating…" : "Rotate key"}
                          </span>
                        </DropdownMenuItem>
                        <DropdownMenuItem
                          disabled={!canDelete}
                          onSelect={() => setPendingDelete(host)}
                          className="text-destructive focus:text-destructive [&_svg]:text-destructive"
                        >
                          <Trash2 className="size-3.5" />
                          <span>Delete</span>
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </div>
                </div>

                <CardDescription className="space-y-1.5 pt-1 text-xs">
                  <span className="flex items-center gap-1.5">
                    <span
                      aria-hidden
                      className={cn(
                        "size-1.5 rounded-full",
                        STATUS_DOT[host.status],
                      )}
                    />
                    <span>{STATUS_LABEL[host.status]}</span>
                    {lastSeen ? (
                      <span className="text-muted-foreground/70">
                        · last seen {lastSeen}
                      </span>
                    ) : null}
                  </span>

                  <span className="flex flex-wrap gap-1.5 text-muted-foreground/80">
                    <span className="rounded-md border border-border/60 bg-muted/40 px-1.5 py-0.5">
                      {ROLE_LABEL[host.role]}
                    </span>
                    <span className="rounded-md border border-border/60 bg-muted/40 px-1.5 py-0.5 font-mono">
                      {host.tokenPrefix}…
                    </span>
                    {host.clientInfo?.hostname ? (
                      <span className="rounded-md border border-border/60 bg-muted/40 px-1.5 py-0.5">
                        {host.clientInfo.hostname}
                      </span>
                    ) : null}
                    {host.clientInfo?.platform ? (
                      <span className="rounded-md border border-border/60 bg-muted/40 px-1.5 py-0.5">
                        {host.clientInfo.platform}
                      </span>
                    ) : null}
                  </span>
                </CardDescription>
              </CardHeader>
            </Card>
          );
        })}
      </div>

      <DeleteHostDialog
        open={pendingDelete !== null}
        onOpenChange={(open) => {
          if (!open) setPendingDelete(null);
        }}
        hostId={pendingDelete?.id ?? null}
        hostName={pendingDelete?.name}
        onDeleted={() => router.refresh()}
      />

      {rotatedKey ? (
        <HostKeyModal
          open
          onOpenChange={(open) => {
            if (!open) setRotatedKey(null);
          }}
          hostId={rotatedKey.host.id}
          hostName={rotatedKey.host.name}
          token={rotatedKey.token}
        />
      ) : null}
    </>
  );
}
