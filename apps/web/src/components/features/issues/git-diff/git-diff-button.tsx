"use client";

import { GitCompareArrows } from "lucide-react";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";

import { GitDiffContent } from "./git-diff-content";

type Props = {
  issueId: string;
};

export function GitDiffButton({ issueId }: Props) {
  const [open, setOpen] = useState(false);
  const tooltip = "View git diff";

  return (
    <>
      <TooltipProvider delayDuration={200}>
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              onClick={() => setOpen(true)}
              aria-label={tooltip}
            >
              <GitCompareArrows className="size-4" />
            </Button>
          </TooltipTrigger>
          <TooltipContent side="bottom">{tooltip}</TooltipContent>
        </Tooltip>
      </TooltipProvider>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="flex h-[85vh] w-[95vw] max-w-[1200px] flex-col gap-0 overflow-hidden p-0">
          <DialogHeader className="shrink-0 border-b border-border/60 px-4 py-3">
            <DialogTitle>Git diff</DialogTitle>
          </DialogHeader>
          <div className="min-h-0 flex-1">
            {open ? <GitDiffContent issueId={issueId} /> : null}
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
