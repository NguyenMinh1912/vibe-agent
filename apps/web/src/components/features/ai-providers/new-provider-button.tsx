"use client";

import { Plus } from "lucide-react";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import type { ProviderKind } from "@/lib/validations/ai-provider-schema";

import { ProviderFormDialog } from "./provider-form-dialog";

type Props = {
  variant?: "default" | "secondary" | "outline" | "ghost";
  size?: "default" | "sm" | "lg";
  label?: string;
  defaultKind?: ProviderKind;
};

export function NewProviderButton({
  variant = "default",
  size = "default",
  label = "New provider",
  defaultKind,
}: Props) {
  const [open, setOpen] = useState(false);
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
        <ProviderFormDialog
          open
          onOpenChange={setOpen}
          defaultKind={defaultKind}
        />
      ) : null}
    </>
  );
}
