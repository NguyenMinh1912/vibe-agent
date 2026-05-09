"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";

import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { RichTextEditor } from "@/components/ui/rich-text-editor";
import {
  ApiClientError,
  createIssueRequest,
  listIssueTypesRequest,
} from "@/lib/api-client";
import {
  CreateIssueSchema,
  type IssueDTO,
  type IssuePriority,
  type IssueStatus,
} from "@/lib/validations/issue-schema";
import type { IssueTypeDTO } from "@/lib/validations/issue-type-schema";
import type { ProjectDTO } from "@/lib/validations/project-schema";
import { cn } from "@/lib/utils";

import {
  PRIORITY_LABEL_DB,
  PRIORITY_OPTIONS,
  STATUS_LABEL_DB,
  STATUS_OPTIONS,
} from "./issue-display";
import { readLastProjectId, rememberLastProjectId } from "./last-project";

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreated?: (issue: IssueDTO) => void;
} & (
  | { projectId: string; projects?: never; defaultProjectId?: never }
  | {
      projectId?: never;
      projects: ProjectDTO[];
      defaultProjectId?: string | null;
    }
);

const selectClass = cn(
  "flex h-8 w-full rounded-md border border-input bg-transparent px-2 text-base md:text-sm shadow-sm transition-colors",
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:border-ring",
  "disabled:cursor-not-allowed disabled:opacity-50",
);

export function CreateIssueDrawer(props: Props) {
  const { open, onOpenChange } = props;
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="right"
        className="flex flex-col p-0"
        aria-describedby={undefined}
      >
        <SheetHeader className="border-b border-border/60 px-5 py-4">
          <SheetTitle>New issue</SheetTitle>
          <SheetDescription>
            Capture work to do in this project.
          </SheetDescription>
        </SheetHeader>
        {open ? (
          <CreateIssueForm
            projectId={props.projectId}
            projects={props.projects}
            defaultProjectId={
              "defaultProjectId" in props ? props.defaultProjectId : undefined
            }
            onCreated={props.onCreated}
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
  onCreated?: (issue: IssueDTO) => void;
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
  onCreated,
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
      const params = new URLSearchParams(searchParams.toString());
      params.set("issue", issue.id);
      router.replace(`${pathname}?${params.toString()}`, { scroll: false });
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
        {projects ? (
          <div className="space-y-2">
            <Label htmlFor="issue-project">Project</Label>
            <select
              id="issue-project"
              className={selectClass}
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
            <Label htmlFor="issue-status">Status</Label>
            <select
              id="issue-status"
              className={selectClass}
              value={status}
              onChange={(e) => setStatus(e.target.value as IssueStatus)}
            >
              {STATUS_OPTIONS.map((s) => (
                <option key={s} value={s}>
                  {STATUS_LABEL_DB[s]}
                </option>
              ))}
            </select>
          </div>
          <div className="space-y-2">
            <Label htmlFor="issue-priority">Priority</Label>
            <select
              id="issue-priority"
              className={selectClass}
              value={priority}
              onChange={(e) => setPriority(e.target.value as IssuePriority)}
            >
              {PRIORITY_OPTIONS.map((p) => (
                <option key={p} value={p}>
                  {PRIORITY_LABEL_DB[p]}
                </option>
              ))}
            </select>
          </div>
        </div>
        {issueTypes.length > 0 ? (
          <div className="space-y-2">
            <Label htmlFor="issue-type">Type</Label>
            <select
              id="issue-type"
              className={selectClass}
              value={typeId}
              onChange={(e) => setTypeId(e.target.value)}
            >
              <option value="">No type</option>
              {issueTypes.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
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
