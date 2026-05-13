"use client";

import { Check, ChevronDown } from "lucide-react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  PriorityIcon,
  StatusIcon,
} from "@/components/ui";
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

import {
  PRIORITY_LABEL_DB,
  PRIORITY_OPTIONS,
  STATUS_LABEL_DB,
  STATUS_OPTIONS,
  dbPriorityToIcon,
  dbStatusToIcon,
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

const nativeSelectClass = cn(
  "flex h-8 w-full rounded-md border border-input bg-transparent px-2 text-base md:text-sm shadow-sm transition-colors",
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:border-ring",
  "disabled:cursor-not-allowed disabled:opacity-50",
);

const dropdownTriggerClass = cn(
  "flex h-8 w-full items-center gap-2 rounded-md border border-input bg-transparent px-2.5 text-sm transition-colors",
  "hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:border-ring",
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
            <DropdownMenu>
              <DropdownMenuTrigger className={dropdownTriggerClass}>
                <StatusIcon status={dbStatusToIcon(status)} />
                <span className="flex-1 text-left">{STATUS_LABEL_DB[status]}</span>
                <ChevronDown className="size-3.5 shrink-0 opacity-50" />
              </DropdownMenuTrigger>
              <DropdownMenuContent
                align="start"
                className="w-[--radix-dropdown-menu-trigger-width]"
              >
                {STATUS_OPTIONS.map((s) => (
                  <DropdownMenuItem
                    key={s}
                    onSelect={() => setStatus(s)}
                    className="gap-2"
                  >
                    <StatusIcon status={dbStatusToIcon(s)} />
                    <span className="flex-1">{STATUS_LABEL_DB[s]}</span>
                    {s === status ? <Check className="size-4" /> : null}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
          <div className="space-y-2">
            <Label>Priority</Label>
            <DropdownMenu>
              <DropdownMenuTrigger className={dropdownTriggerClass}>
                <PriorityIcon priority={dbPriorityToIcon(priority)} />
                <span className="flex-1 text-left">{PRIORITY_LABEL_DB[priority]}</span>
                <ChevronDown className="size-3.5 shrink-0 opacity-50" />
              </DropdownMenuTrigger>
              <DropdownMenuContent
                align="start"
                className="w-[--radix-dropdown-menu-trigger-width]"
              >
                {PRIORITY_OPTIONS.map((p) => (
                  <DropdownMenuItem
                    key={p}
                    onSelect={() => setPriority(p)}
                    className="gap-2"
                  >
                    <PriorityIcon priority={dbPriorityToIcon(p)} />
                    <span className="flex-1">{PRIORITY_LABEL_DB[p]}</span>
                    {p === priority ? <Check className="size-4" /> : null}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>
        {issueTypes.length > 0 ? (
          <div className="space-y-2">
            <Label>Type</Label>
            <DropdownMenu>
              <DropdownMenuTrigger className={dropdownTriggerClass}>
                {typeId ? (
                  <span
                    className="size-2.5 shrink-0 rounded-full"
                    style={{
                      backgroundColor:
                        issueTypes.find((t) => t.id === typeId)?.color ??
                        "#6B7280",
                    }}
                  />
                ) : (
                  <span className="size-2.5 shrink-0 rounded-full bg-muted-foreground/30" />
                )}
                <span className="flex-1 text-left">
                  {typeId
                    ? (issueTypes.find((t) => t.id === typeId)?.name ?? "No type")
                    : "No type"}
                </span>
                <ChevronDown className="size-3.5 shrink-0 opacity-50" />
              </DropdownMenuTrigger>
              <DropdownMenuContent
                align="start"
                className="w-[--radix-dropdown-menu-trigger-width]"
              >
                <DropdownMenuItem
                  onSelect={() => setTypeId("")}
                  className="gap-2"
                >
                  <span className="size-2.5 shrink-0 rounded-full bg-muted-foreground/30" />
                  <span className="flex-1">No type</span>
                  {typeId === "" ? <Check className="size-4" /> : null}
                </DropdownMenuItem>
                {issueTypes.map((t) => (
                  <DropdownMenuItem
                    key={t.id}
                    onSelect={() => setTypeId(t.id)}
                    className="gap-2"
                  >
                    <span
                      className="size-2.5 shrink-0 rounded-full"
                      style={{ backgroundColor: t.color }}
                    />
                    <span className="flex-1">{t.name}</span>
                    {t.id === typeId ? <Check className="size-4" /> : null}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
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
