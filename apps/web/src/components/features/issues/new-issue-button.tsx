"use client";

import { Plus } from "lucide-react";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import type { IssueDTO } from "@/lib/validations/issue-schema";

import { CreateIssueDrawer } from "./create-issue-drawer";

type Props = {
  projectId: string;
  variant?: "default" | "secondary" | "outline" | "ghost";
  size?: "default" | "sm" | "lg";
  label?: string;
  onCreated?: (issue: IssueDTO) => void;
  // Forwarded to CreateIssueDrawer. Stream view passes false so creating
  // an issue drops a card in place instead of popping the issue drawer.
  openAfterCreate?: boolean;
};

export function NewIssueButton({
  projectId,
  variant = "default",
  size = "default",
  label = "New issue",
  onCreated,
  openAfterCreate,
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
      <CreateIssueDrawer
        projectId={projectId}
        open={open}
        onOpenChange={setOpen}
        onCreated={onCreated}
        openAfterCreate={openAfterCreate}
      />
    </>
  );
}
