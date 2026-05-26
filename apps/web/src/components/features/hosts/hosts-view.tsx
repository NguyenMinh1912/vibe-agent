"use client";

import { Plus } from "lucide-react";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import type {
  CreatedHostKeyDTO,
  HostDTO,
} from "@/lib/validations/host-schema";

import { HostCreateDialog } from "./host-create-dialog";
import { HostKeyModal } from "./host-key-modal";
import { HostList } from "./host-list";

export function HostsView({ hosts }: { hosts: HostDTO[] }) {
  const [open, setOpen] = useState(false);
  const [created, setCreated] = useState<CreatedHostKeyDTO | null>(null);

  return (
    <div className="space-y-6 p-6">
      <header className="flex items-center justify-between gap-4">
        <div>
          <h1 className="text-lg font-semibold tracking-tight">Hosts</h1>
          <p className="text-sm text-muted-foreground">
            {hosts.length === 0
              ? "No hosts connected yet."
              : `${hosts.length} host${hosts.length === 1 ? "" : "s"}`}
          </p>
        </div>
        <Button type="button" size="sm" onClick={() => setOpen(true)}>
          <Plus className="size-4" />
          Connect host
        </Button>
      </header>

      {hosts.length === 0 ? (
        <div className="flex flex-col items-center justify-center gap-3 rounded-lg border border-dashed border-border/60 bg-muted/20 p-12 text-center">
          <p className="max-w-md text-sm text-muted-foreground">
            A host is a local machine running the vibe-agent process. Connect
            one to run sessions on your hardware — generate an API key here
            and paste it into your local agent&apos;s config to pair them.
          </p>
          <Button type="button" size="sm" onClick={() => setOpen(true)}>
            <Plus className="size-4" />
            Connect your first host
          </Button>
        </div>
      ) : (
        <HostList hosts={hosts} />
      )}

      {open ? (
        <HostCreateDialog
          open
          onOpenChange={setOpen}
          onCreated={(result) => {
            setCreated(result);
            setOpen(false);
          }}
        />
      ) : null}
      {created ? (
        <HostKeyModal
          open
          onOpenChange={(next) => {
            if (!next) setCreated(null);
          }}
          hostId={created.host.id}
          hostName={created.host.name}
          token={created.token}
        />
      ) : null}
    </div>
  );
}
