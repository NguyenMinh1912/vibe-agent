"use client";

import { Plus } from "lucide-react";
import { useState } from "react";

import { Button } from "@/components/ui/button";

import { McpServerFormDialog } from "./mcp-server-form-dialog";

type Props = {
  variant?: "default" | "secondary" | "outline" | "ghost";
  size?: "default" | "sm" | "lg";
  label?: string;
};

export function NewMcpServerButton({
  variant = "default",
  size = "default",
  label = "Add MCP server",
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
        <McpServerFormDialog open onOpenChange={setOpen} />
      ) : null}
    </>
  );
}
