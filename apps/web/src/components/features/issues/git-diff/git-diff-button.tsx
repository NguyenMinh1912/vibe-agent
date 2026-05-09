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
        <DialogContent className="flex h-[100dvh] max-h-[100dvh] w-screen max-w-none flex-col gap-0 overflow-hidden rounded-none border-0 p-0 sm:h-[85vh] sm:max-h-[calc(100dvh-2rem)] sm:w-[95vw] sm:max-w-[1200px] sm:rounded-lg sm:border">
          <DialogHeader className="shrink-0 border-b border-border/60 px-3 py-2 sm:px-4 sm:py-3">
            <DialogTitle className="text-sm sm:text-base">Git diff</DialogTitle>
          </DialogHeader>
          <div className="min-h-0 flex-1">
            {open ? <GitDiffContent issueId={issueId} /> : null}
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
