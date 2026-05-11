"use client";

import { Plus } from "lucide-react";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import type { CreatedHostKeyDTO } from "@/lib/validations/host-schema";

import { HostCreateDialog } from "./host-create-dialog";
import { HostKeyModal } from "./host-key-modal";

type Props = {
  variant?: "default" | "secondary" | "outline" | "ghost";
  size?: "default" | "sm" | "lg";
  label?: string;
};

export function NewHostButton({
  variant = "default",
  size = "default",
  label = "Connect host",
}: Props) {
  const [open, setOpen] = useState(false);
  const [created, setCreated] = useState<CreatedHostKeyDTO | null>(null);
  return (
    <>
      <Button
        type="button"
        variant={variant}
        size={size}
        onClick={() => setOpen(true)}
      >
        <Plus className="size-4" />
        {label}
      </Button>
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
          hostName={created.host.name}
          token={created.token}
        />
      ) : null}
    </>
  );
}
