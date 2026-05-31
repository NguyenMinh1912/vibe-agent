"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { RichTextEditor } from "@/components/ui/rich-text-editor";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import {
  ApiClientError,
  createIssueRequest,
  listIssueTypesRequest,
} from "@/lib/api-client";
import { cn } from "@/lib/utils";
import {
  CreateIssueSchema,
  type IssueDTO,
  type IssuePriority,
  type IssueStatus,
} from "@/lib/validations/issue-schema";
import type { IssueTypeDTO } from "@/lib/validations/issue-type-schema";
import type { ProjectDTO } from "@/lib/validations/project-schema";

import { PriorityDropdown, StatusDropdown, TypeDropdown } from "./inline-issue-fields";
import { readLastProjectId, rememberLastProjectId } from "./last-project";

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreated?: (issue: IssueDTO) => void;
  // When false, creating an issue won't navigate to `?issue=<id>` to pop
  // the issue drawer open. Used by the stream view, where the new card
  // shows up in place and an extra drawer just gets in the way.
  openAfterCreate?: boolean;
  // When set, the new issue is created as a child of this issue. The
  // project selector is locked to the parent's project (callers passing
  // `projects` should already filter to the parent's project anyway —
  // we don't validate that here). Shown as a non-editable chip at the
  // top of the form so it's obvious what's happening.
  parent?: { id: string; key: string; title: string } | null;
} & (
  | { projectId: string; projects?: never; defaultProjectId?: never }
  | {
      projectId?: never;
      projects: ProjectDTO[];
      defaultProjectId?: string | null;
    }
);

const nativeSelectClass = cn(
  "flex h-8 w-full rounded-md border border-input bg-transparent px-2 text-base md:text-sm shadow-sm transition-colors",
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:border-ring",
  "disabled:cursor-not-allowed disabled:opacity-50",
);

export function CreateIssueDrawer(props: Props) {
  const { open, onOpenChange, parent } = props;
  const openAfterCreate = props.openAfterCreate ?? true;
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="right"
        className="flex flex-col p-0"
        aria-describedby={undefined}
      >
        <SheetHeader className="border-b border-border/60 px-5 py-4">
          <SheetTitle>{parent ? "New sub-issue" : "New issue"}</SheetTitle>
          <SheetDescription>
            {parent
              ? `Will be created under ${parent.key}.`
              : "Capture work to do in this project."}
          </SheetDescription>
        </SheetHeader>
        {open ? (
          <CreateIssueForm
            projectId={props.projectId}
            projects={props.projects}
            defaultProjectId={
              "defaultProjectId" in props ? props.defaultProjectId : undefined
            }
            parent={parent ?? null}
            onCreated={props.onCreated}
            openAfterCreate={openAfterCreate}
            onClose={() => onOpenChange(false)}
          />
        ) : null}
      </SheetContent>
    </Sheet>
  );
}

type FormProps = {
  projectId?: string;
  projects?: ProjectDTO[];
  defaultProjectId?: string | null;
  parent?: { id: string; key: string; title: string } | null;
  onCreated?: (issue: IssueDTO) => void;
  openAfterCreate?: boolean;
  onClose: () => void;
};

function pickInitialProjectId(
  projects: ProjectDTO[] | undefined,
  fallbackId: string | null | undefined,
): string {
  if (!projects || projects.length === 0) return "";
  const stored = readLastProjectId();
  if (stored && projects.some((p) => p.id === stored)) return stored;
  if (fallbackId && projects.some((p) => p.id === fallbackId)) return fallbackId;
  return projects[0]?.id ?? "";
}

function CreateIssueForm({
  projectId,
  projects,
  defaultProjectId,
  parent,
  onCreated,
  openAfterCreate = true,
  onClose,
}: FormProps) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  const [selectedProjectId, setSelectedProjectId] = useState<string>(() =>
    projectId ?? pickInitialProjectId(projects, defaultProjectId),
  );
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState<string | null>(null);
  const [status, setStatus] = useState<IssueStatus>("backlog");
  const [priority, setPriority] = useState<IssuePriority>("no_priority");
  const [typeId, setTypeId] = useState<string>("");
  const [issueTypes, setIssueTypes] = useState<IssueTypeDTO[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const activeProjectId = projectId ?? selectedProjectId;

  useEffect(() => {
    if (!activeProjectId) return;
    setTypeId("");
    listIssueTypesRequest(activeProjectId)
      .then(setIssueTypes)
      .catch(() => setIssueTypes([]));
  }, [activeProjectId]);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);

    const targetProjectId = projectId ?? selectedProjectId;
    if (!targetProjectId) {
      setError("Select a project");
      return;
    }

    const parsed = CreateIssueSchema.safeParse({
      projectId: targetProjectId,
      title,
      description: description ?? undefined,
      status,
      priority,
      typeId: typeId.length > 0 ? typeId : null,
      parentIssueId: parent?.id ?? undefined,
    });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? "Invalid input");
      return;
    }

    setSubmitting(true);
    try {
      const issue = await createIssueRequest(parsed.data);
      rememberLastProjectId(issue.projectId);
      onCreated?.(issue);
      onClose();
      if (openAfterCreate) {
        const params = new URLSearchParams(searchParams.toString());
        params.set("issue", issue.id);
        router.replace(`${pathname}?${params.toString()}`, { scroll: false });
      }
      router.refresh();
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : "Something went wrong",
      );
      setSubmitting(false);
    }
  }

  return (
    <form
      className="flex min-h-0 flex-1 flex-col"
      onSubmit={handleSubmit}
      noValidate
    >
      <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4">
        {parent ? (
          <div className="space-y-2">
            <Label>Parent issue</Label>
            <div className="flex items-center gap-2 rounded-md border border-input bg-muted/40 px-2.5 py-2 text-sm">
              <span className="font-mono text-xs text-muted-foreground">
                {parent.key}
              </span>
              <span className="truncate" title={parent.title}>
                {parent.title}
              </span>
            </div>
          </div>
        ) : null}
        {projects ? (
          <div className="space-y-2">
            <Label htmlFor="issue-project">Project</Label>
            <select
              id="issue-project"
              className={nativeSelectClass}
              value={selectedProjectId}
              onChange={(e) => setSelectedProjectId(e.target.value)}
              disabled={projects.length === 0}
            >
              {projects.length === 0 ? (
                <option value="">No projects available</option>
              ) : null}
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>
        ) : null}
        <div className="space-y-2">
          <Label htmlFor="issue-title">Title</Label>
          <Input
            id="issue-title"
            autoFocus
            placeholder="Short summary"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            required
            maxLength={200}
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="issue-description">Description</Label>
          <div
            id="issue-description"
            className="min-h-[12rem] rounded-md border border-input bg-transparent p-3 transition-colors focus-within:border-ring focus-within:ring-2 focus-within:ring-ring"
          >
            <RichTextEditor
              value={description}
              placeholder="Add more context… Press / for commands, # for files"
              projectId={projectId ?? selectedProjectId}
              onChange={setDescription}
            />
          </div>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-2">
            <Label>Status</Label>
            <StatusDropdown value={status} onChange={setStatus} variant="field" />
          </div>
          <div className="space-y-2">
            <Label>Priority</Label>
            <PriorityDropdown value={priority} onChange={setPriority} variant="field" />
          </div>
        </div>
        {issueTypes.length > 0 ? (
          <div className="space-y-2">
            <Label>Type</Label>
            <TypeDropdown
              value={typeId}
              onChange={setTypeId}
              issueTypes={issueTypes}
              variant="field"
            />
          </div>
        ) : null}
        {error ? (
          <p className="text-sm text-destructive" role="alert">
            {error}
          </p>
        ) : null}
        <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:justify-end">
          <Button
            type="button"
            variant="ghost"
            onClick={onClose}
            disabled={submitting}
            className="w-full sm:w-auto"
          >
            Cancel
          </Button>
          <Button
            type="submit"
            disabled={submitting}
            className="w-full sm:w-auto"
          >
            {submitting ? "Creating…" : "Create issue"}
          </Button>
        </div>
      </div>
    </form>
  );
}
