import type { IssueDTO } from "@/lib/validations/issue-schema";

import { IssueRow } from "./issue-row";

export function IssueList({ issues }: { issues: IssueDTO[] }) {
  if (issues.length === 0) {
    return (
      <div className="rounded-lg border border-dashed border-border/60 bg-muted/20 p-8 text-center text-sm text-muted-foreground">
        No issues yet. Create the first one to get started.
      </div>
    );
  }
  return (
    <div className="overflow-hidden rounded-lg border border-border/60">
      {issues.map((issue) => (
        <IssueRow key={issue.id} issue={issue} />
      ))}
    </div>
  );
}
