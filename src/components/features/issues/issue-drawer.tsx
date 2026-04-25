"use client";

import { Maximize2, X } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback } from "react";

import {
  Sheet,
  SheetContent,
  SheetTitle,
} from "@/components/ui";
import { Button } from "@/components/ui/button";
import { SessionsSection } from "@/components/features/sessions";
import type { IssueDTO } from "@/lib/validations/issue-schema";

import {
  InlineDescription,
  InlinePriority,
  InlineStatus,
  InlineTitle,
  useInlineIssue,
} from "./inline-issue-fields";

const dateFormat = new Intl.DateTimeFormat(undefined, {
  dateStyle: "medium",
  timeStyle: "short",
});

type Props = {
  projectId: string;
  issues: IssueDTO[];
};

export function IssueDrawer({ projectId, issues }: Props) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const issueId = searchParams.get("issue");
  const issue = issueId ? issues.find((i) => i.id === issueId) ?? null : null;
  const open = Boolean(issueId);

  function close() {
    const params = new URLSearchParams(searchParams.toString());
    params.delete("issue");
    const qs = params.toString();
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
  }

  const openSessionInDetail = useCallback(
    (sessionId: string) => {
      if (!issue) return;
      router.push(
        `/projects/${projectId}/issues/${issue.id}?session=${sessionId}`,
      );
    },
    [issue, projectId, router],
  );

  return (
    <Sheet
      open={open}
      onOpenChange={(next) => {
        if (!next) close();
      }}
    >
      <SheetContent
        side="right"
        className="flex flex-col p-0"
        aria-describedby={undefined}
      >
        <div className="flex items-center justify-between border-b border-border/60 px-3 py-2">
          <p className="text-xs uppercase tracking-wide text-muted-foreground">
            Issue
          </p>
          <div className="flex items-center gap-1">
            {issue ? (
              <Button
                asChild
                variant="ghost"
                size="icon-sm"
                title="Open full detail"
              >
                <Link href={`/projects/${projectId}/issues/${issue.id}`}>
                  <Maximize2 className="size-4" />
                  <span className="sr-only">Open full detail</span>
                </Link>
              </Button>
            ) : null}
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              onClick={close}
              title="Close"
            >
              <X className="size-4" />
              <span className="sr-only">Close</span>
            </Button>
          </div>
        </div>

        {issue ? (
          <DrawerBody issue={issue} onOpenSession={openSessionInDetail} />
        ) : (
          <div className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center text-sm text-muted-foreground">
            <SheetTitle className="text-base">Issue not found</SheetTitle>
            <p>It may have been deleted or moved.</p>
          </div>
        )}
      </SheetContent>
    </Sheet>
  );
}

function DrawerBody({
  issue: initial,
  onOpenSession,
}: {
  issue: IssueDTO;
  onOpenSession: (sessionId: string) => void;
}) {
  const { issue, error, save } = useInlineIssue(initial);

  return (
    <div className="flex-1 space-y-5 overflow-y-auto p-5">
      <SheetTitle asChild>
        <InlineTitle
          value={issue.title}
          onSave={(title) => save({ title })}
          className="text-lg font-semibold leading-tight"
        />
      </SheetTitle>
      <dl className="grid grid-cols-[6rem_1fr] items-center gap-y-2 text-sm">
        <dt className="text-muted-foreground">Status</dt>
        <dd>
          <InlineStatus
            value={issue.status}
            onSave={(status) => save({ status })}
          />
        </dd>
        <dt className="text-muted-foreground">Priority</dt>
        <dd>
          <InlinePriority
            value={issue.priority}
            onSave={(priority) => save({ priority })}
          />
        </dd>
        <dt className="text-muted-foreground">Updated</dt>
        <dd>{dateFormat.format(new Date(issue.updatedAt))}</dd>
        <dt className="text-muted-foreground">Created</dt>
        <dd>{dateFormat.format(new Date(issue.createdAt))}</dd>
      </dl>
      <div className="space-y-2">
        <p className="text-xs uppercase tracking-wide text-muted-foreground">
          Description
        </p>
        <InlineDescription
          value={issue.description}
          onSave={(description) => save({ description })}
        />
      </div>
      <SessionsSection issueId={issue.id} onOpenSession={onOpenSession} />
      {error ? (
        <p className="text-sm text-destructive" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}
