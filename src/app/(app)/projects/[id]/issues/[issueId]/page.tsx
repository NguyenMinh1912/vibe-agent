import { ChevronLeft } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";

import { PriorityIcon, StatusIcon } from "@/components/ui";
import {
  PRIORITY_LABEL_DB,
  STATUS_LABEL_DB,
  dbPriorityToIcon,
  dbStatusToIcon,
} from "@/components/features/issues/issue-display";
import { ErrorCode, isApiError } from "@/lib/api";
import { getIssueById } from "@/server/issues";
import { getProjectById } from "@/server/projects";

const ParamsSchema = z.object({
  id: z.string().uuid(),
  issueId: z.string().uuid(),
});

const dateFormat = new Intl.DateTimeFormat(undefined, {
  dateStyle: "medium",
  timeStyle: "short",
});

export default async function IssueDetailPage({
  params,
}: {
  params: Promise<{ id: string; issueId: string }>;
}) {
  const resolved = await params;
  const parsed = ParamsSchema.safeParse(resolved);
  if (!parsed.success) notFound();

  let project;
  let issue;
  try {
    [project, issue] = await Promise.all([
      getProjectById(parsed.data.id),
      getIssueById(parsed.data.issueId),
    ]);
  } catch (err) {
    if (isApiError(err) && err.code === ErrorCode.NOT_FOUND) notFound();
    throw err;
  }

  if (issue.projectId !== parsed.data.id) notFound();

  return (
    <div className="space-y-6 p-6">
      <Link
        href={`/projects/${project.id}`}
        className="inline-flex items-center gap-1 text-sm text-muted-foreground transition-colors hover:text-foreground"
      >
        <ChevronLeft className="size-4" />
        {project.name}
      </Link>

      <header className="space-y-3">
        <h1 className="text-2xl font-semibold tracking-tight">
          {issue.title}
        </h1>
        <div className="flex flex-wrap items-center gap-4 text-sm">
          <span className="flex items-center gap-2">
            <StatusIcon status={dbStatusToIcon(issue.status)} />
            {STATUS_LABEL_DB[issue.status]}
          </span>
          <span className="flex items-center gap-2">
            <PriorityIcon priority={dbPriorityToIcon(issue.priority)} />
            {PRIORITY_LABEL_DB[issue.priority]}
          </span>
          <span className="text-muted-foreground">
            Updated {dateFormat.format(new Date(issue.updatedAt))}
          </span>
        </div>
      </header>

      <section className="space-y-2">
        <h2 className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
          Description
        </h2>
        {issue.description ? (
          <p className="whitespace-pre-wrap text-sm leading-relaxed">
            {issue.description}
          </p>
        ) : (
          <p className="text-sm text-muted-foreground">No description</p>
        )}
      </section>
    </div>
  );
}
