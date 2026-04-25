import { ChevronLeft } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";

import { IssueDetail } from "@/components/features/issues/issue-detail";
import { ErrorCode, isApiError } from "@/lib/api";
import { IdSchema } from "@/lib/validations/common";
import { getIssueById } from "@/server/issues";
import { getProjectById } from "@/server/projects";

export default async function IssueDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const resolved = await params;
  const parsed = IdSchema.safeParse(resolved);
  if (!parsed.success) notFound();

  let issue;
  try {
    issue = await getIssueById(parsed.data.id);
  } catch (err) {
    if (isApiError(err) && err.code === ErrorCode.NOT_FOUND) notFound();
    throw err;
  }

  const project = await getProjectById(issue.projectId).catch(() => null);

  return (
    <div className="mx-auto max-w-3xl space-y-6 p-6">
      <Link
        href={`/projects/${issue.projectId}`}
        className="inline-flex items-center gap-1 text-sm text-muted-foreground transition-colors hover:text-foreground"
      >
        <ChevronLeft className="size-4" />
        {project ? project.name : "Back to project"}
      </Link>

      <IssueDetail issue={issue} />
    </div>
  );
}
