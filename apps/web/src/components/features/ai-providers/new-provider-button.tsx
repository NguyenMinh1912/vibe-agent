"use client";

import { Plus } from "lucide-react";
import { useState } from "react";

import { Button } from "@/components/ui/button";

import { ProviderFormDialog } from "./provider-form-dialog";

type Props = {
  variant?: "default" | "secondary" | "outline" | "ghost";
  size?: "default" | "sm" | "lg";
  label?: string;
};

export function NewProviderButton({
  variant = "default",
  size = "default",
  label = "New provider",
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
        <ProviderFormDialog open onOpenChange={setOpen} />
      ) : null}
    </>
  );
}
