"use client";

import { Code2 } from "lucide-react";
import Link from "next/link";

import { Button } from "@/components/ui/button";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";

type Props = {
  projectId: string;
  issueId: string;
};

export function OpenOnlineEditorButton({ projectId, issueId }: Props) {
  return (
    <TooltipProvider delayDuration={200}>
      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            asChild
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label="Open in online editor"
          >
            <Link href={`/projects/${projectId}/issues/${issueId}/editor`}>
              <Code2 className="size-4" />
            </Link>
          </Button>
        </TooltipTrigger>
        <TooltipContent side="bottom">Open in online editor</TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}
