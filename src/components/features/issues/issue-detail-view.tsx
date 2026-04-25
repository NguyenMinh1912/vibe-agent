"use client";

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
  issue: IssueDTO;
};

export function IssueDetailView({ issue: initial }: Props) {
  const { issue, error, save } = useInlineIssue(initial);

  return (
    <>
      <header className="space-y-3">
        <InlineTitle
          value={issue.title}
          onSave={(title) => save({ title })}
          className="text-2xl font-semibold tracking-tight"
        />
        <div className="flex flex-wrap items-center gap-3 text-sm">
          <InlineStatus
            value={issue.status}
            onSave={(status) => save({ status })}
          />
          <InlinePriority
            value={issue.priority}
            onSave={(priority) => save({ priority })}
          />
          <span className="text-muted-foreground">
            Updated {dateFormat.format(new Date(issue.updatedAt))}
          </span>
        </div>
      </header>

      <section className="space-y-2">
        <h2 className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
          Description
        </h2>
        <InlineDescription
          value={issue.description}
          onSave={(description) => save({ description })}
          rows={6}
        />
      </section>

      {error ? (
        <p className="text-sm text-destructive" role="alert">
          {error}
        </p>
      ) : null}
    </>
  );
}
