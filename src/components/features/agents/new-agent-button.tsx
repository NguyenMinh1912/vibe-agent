"use client";

import { Plus } from "lucide-react";
import { useState } from "react";

import { Button } from "@/components/ui/button";

import { AgentFormDialog } from "./agent-form-dialog";

type Props = {
  variant?: "default" | "secondary" | "outline" | "ghost";
  size?: "default" | "sm" | "lg";
  label?: string;
};

export function NewAgentButton({
  variant = "default",
  size = "default",
  label = "New agent",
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
        <AgentFormDialog open onOpenChange={setOpen} />
      ) : null}
    </>
  );
}
