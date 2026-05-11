"use client";

import { Check, ChevronsUpDown, Plus, Server, Settings } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { ApiClientError, setActiveHostRequest } from "@/lib/api-client";
import { cn } from "@/lib/utils";
import type { HostDTO, HostStatus } from "@/lib/validations/host-schema";

const STATUS_DOT: Record<HostStatus, string> = {
  awaiting_connection: "bg-amber-500",
  connected: "bg-emerald-500",
  disconnected: "bg-muted-foreground/60",
};

type Props = {
  hosts: HostDTO[];
  activeHostId: string | null;
  collapsed?: boolean;
};

export function SidebarHostSelector({
  hosts,
  activeHostId,
  collapsed = false,
}: Props) {
  const router = useRouter();
  const [pending, setPending] = useState<string | null>(null);
  const activeHost = hosts.find((h) => h.id === activeHostId) ?? null;
  const triggerLabel = activeHost?.name ?? "No host selected";
  const triggerStatus = activeHost?.status ?? "awaiting_connection";

  async function select(hostId: string | null) {
    if (hostId === activeHostId) return;
    setPending(hostId ?? "__clear__");
    try {
      await setActiveHostRequest({ hostId });
      router.refresh();
    } catch (err) {
      console.error("Failed to set active host:", err);
      if (err instanceof ApiClientError) {
        // Surface via toast in a later iteration; for now silent so the
        // dropdown doesn't render an error state where there's no room.
      }
    } finally {
      setPending(null);
    }
  }

  if (collapsed) {
    return (
      <DropdownMenu>
        <Tooltip>
          <TooltipTrigger asChild>
            <DropdownMenuTrigger
              aria-label="Host"
              className="relative flex size-10 items-center justify-center rounded-md transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <Server className="size-4 text-muted-foreground" />
              <span
                aria-hidden
                className={cn(
                  "absolute bottom-1.5 right-1.5 size-1.5 rounded-full ring-2 ring-background",
                  STATUS_DOT[triggerStatus],
                )}
              />
            </DropdownMenuTrigger>
          </TooltipTrigger>
          <TooltipContent side="right">{triggerLabel}</TooltipContent>
        </Tooltip>
        <DropdownMenuContent align="start" side="right" className="w-64">
          <HostMenuItems
            hosts={hosts}
            activeHostId={activeHostId}
            pending={pending}
            onSelect={(id) => void select(id)}
          />
        </DropdownMenuContent>
      </DropdownMenu>
    );
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger className="group flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
        <span
          aria-hidden
          className={cn(
            "size-1.5 shrink-0 rounded-full",
            STATUS_DOT[triggerStatus],
          )}
        />
        <Server className="size-3.5 shrink-0 text-muted-foreground" />
        <span
          className={cn(
            "flex-1 truncate text-sm",
            activeHost ? "font-medium" : "text-muted-foreground",
          )}
        >
          {triggerLabel}
        </span>
        <ChevronsUpDown className="size-3.5 text-muted-foreground" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-64">
        <HostMenuItems
          hosts={hosts}
          activeHostId={activeHostId}
          pending={pending}
          onSelect={(id) => void select(id)}
        />
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function HostMenuItems({
  hosts,
  activeHostId,
  pending,
  onSelect,
}: {
  hosts: HostDTO[];
  activeHostId: string | null;
  pending: string | null;
  onSelect: (hostId: string | null) => void;
}) {
  return (
    <>
      <DropdownMenuLabel>Hosts</DropdownMenuLabel>
      {hosts.length === 0 ? (
        <DropdownMenuItem disabled>No hosts connected</DropdownMenuItem>
      ) : (
        hosts.map((host) => (
          <DropdownMenuItem
            key={host.id}
            disabled={pending === host.id}
            onSelect={(e) => {
              e.preventDefault();
              onSelect(host.id);
            }}
          >
            <span
              aria-hidden
              className={cn(
                "size-1.5 rounded-full",
                STATUS_DOT[host.status],
              )}
            />
            <span className="flex-1 truncate">{host.name}</span>
            {host.id === activeHostId ? (
              <Check className="size-3.5 text-muted-foreground" />
            ) : null}
          </DropdownMenuItem>
        ))
      )}
      <DropdownMenuSeparator />
      <DropdownMenuItem asChild>
        <Link href="/hosts">
          <Plus className="size-3.5" />
          Connect host
        </Link>
      </DropdownMenuItem>
      <DropdownMenuItem asChild>
        <Link href="/hosts">
          <Settings className="size-3.5" />
          Manage hosts
        </Link>
      </DropdownMenuItem>
    </>
  );
}
