"use client";

import { Plus, Trash2 } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { IssueTypeIcon } from "@/components/ui/issue-type-icon";
import { Label } from "@/components/ui/label";
import {
  ApiClientError,
  createIssueTypeRequest,
  deleteIssueTypeRequest,
  listIssueTypesRequest,
  updateIssueTypeRequest,
} from "@/lib/api-client";
import {
  CreateIssueTypeSchema,
  UpdateIssueTypeSchema,
  type IssueTypeDTO,
} from "@/lib/validations/issue-type-schema";
import type { ProjectDTO } from "@/lib/validations/project-schema";
import { cn } from "@/lib/utils";

import { IssueTypeIconPickerDialog } from "./issue-type-icon-picker-dialog";
import { SectionCard } from "./section-card";

type Props = {
  project: ProjectDTO;
};

type RowDraft = {
  name: string;
  color: string;
  icon: string | null;
};

const DEFAULT_NEW_COLOR = "#6B7280";

function toDraft(type: IssueTypeDTO): RowDraft {
  return { name: type.name, color: type.color, icon: type.icon };
}

function isDirty(type: IssueTypeDTO, draft: RowDraft): boolean {
  return (
    draft.name.trim() !== type.name ||
    draft.color !== type.color ||
    draft.icon !== type.icon
  );
}

export function IssueTypesSection({ project }: Props) {
  const [types, setTypes] = useState<IssueTypeDTO[] | null>(null);
  const [drafts, setDrafts] = useState<Record<string, RowDraft>>({});
  const [busyId, setBusyId] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [pickerOpenFor, setPickerOpenFor] = useState<string | "__new__" | null>(
    null,
  );

  const [creating, setCreating] = useState(false);
  const [newName, setNewName] = useState("");
  const [newColor, setNewColor] = useState(DEFAULT_NEW_COLOR);
  const [newIcon, setNewIcon] = useState<string | null>(null);
  const [createError, setCreateError] = useState<string | null>(null);
  const [submittingNew, setSubmittingNew] = useState(false);

  useEffect(() => {
    let cancelled = false;
    listIssueTypesRequest(project.id)
      .then((list) => {
        if (cancelled) return;
        setLoadError(null);
        setTypes(list);
        setDrafts(
          Object.fromEntries(list.map((t) => [t.id, toDraft(t)])),
        );
      })
      .catch((err) => {
        if (cancelled) return;
        setLoadError(
          err instanceof ApiClientError
            ? err.message
            : "Failed to load issue types",
        );
      });
    return () => {
      cancelled = true;
    };
  }, [project.id]);

  function updateDraft(id: string, patch: Partial<RowDraft>) {
    setDrafts((prev) => ({ ...prev, [id]: { ...prev[id]!, ...patch } }));
  }

  function resetDraft(type: IssueTypeDTO) {
    setDrafts((prev) => ({ ...prev, [type.id]: toDraft(type) }));
  }

  async function handleSaveRow(type: IssueTypeDTO) {
    const draft = drafts[type.id];
    if (!draft) return;
    const patch: { name?: string; color?: string; icon?: string | null } = {};
    const trimmed = draft.name.trim();
    if (trimmed !== type.name) patch.name = trimmed;
    if (draft.color !== type.color) patch.color = draft.color;
    if (draft.icon !== type.icon) patch.icon = draft.icon;
    if (Object.keys(patch).length === 0) return;

    const parsed = UpdateIssueTypeSchema.safeParse(patch);
    if (!parsed.success) {
      toast.error(parsed.error.issues[0]?.message ?? "Invalid input");
      return;
    }

    setBusyId(type.id);
    try {
      const updated = await updateIssueTypeRequest(
        project.id,
        type.id,
        parsed.data,
      );
      setTypes((prev) =>
        prev ? prev.map((t) => (t.id === updated.id ? updated : t)) : prev,
      );
      setDrafts((prev) => ({ ...prev, [updated.id]: toDraft(updated) }));
      toast.success("Issue type saved");
    } catch (err) {
      toast.error(
        err instanceof ApiClientError ? err.message : "Failed to save",
      );
    } finally {
      setBusyId(null);
    }
  }

  async function handleDelete(type: IssueTypeDTO) {
    const confirmed = window.confirm(
      `Delete issue type "${type.name}"? Issues using this type will become untyped.`,
    );
    if (!confirmed) return;

    setBusyId(type.id);
    try {
      await deleteIssueTypeRequest(project.id, type.id);
      setTypes((prev) => (prev ? prev.filter((t) => t.id !== type.id) : prev));
      setDrafts((prev) => {
        const next = { ...prev };
        delete next[type.id];
        return next;
      });
      toast.success("Issue type deleted");
    } catch (err) {
      toast.error(
        err instanceof ApiClientError ? err.message : "Failed to delete",
      );
    } finally {
      setBusyId(null);
    }
  }

  function startCreate() {
    setCreating(true);
    setNewName("");
    setNewColor(DEFAULT_NEW_COLOR);
    setNewIcon(null);
    setCreateError(null);
  }

  function cancelCreate() {
    setCreating(false);
    setNewName("");
    setNewColor(DEFAULT_NEW_COLOR);
    setNewIcon(null);
    setCreateError(null);
  }

  async function handleCreate(e: FormEvent) {
    e.preventDefault();
    setCreateError(null);

    const parsed = CreateIssueTypeSchema.safeParse({
      name: newName,
      color: newColor,
      icon: newIcon,
    });
    if (!parsed.success) {
      setCreateError(parsed.error.issues[0]?.message ?? "Invalid input");
      return;
    }

    setSubmittingNew(true);
    try {
      const created = await createIssueTypeRequest(project.id, parsed.data);
      setTypes((prev) => (prev ? [...prev, created] : [created]));
      setDrafts((prev) => ({ ...prev, [created.id]: toDraft(created) }));
      cancelCreate();
      toast.success("Issue type added");
    } catch (err) {
      setCreateError(
        err instanceof ApiClientError ? err.message : "Failed to create",
      );
    } finally {
      setSubmittingNew(false);
    }
  }

  const pickerDraft =
    pickerOpenFor === "__new__"
      ? { name: newName, color: newColor, icon: newIcon }
      : pickerOpenFor
        ? drafts[pickerOpenFor]
        : null;

  return (
    <SectionCard
      id="issue-types"
      title="Issue types"
      description="Categorize issues in this project. Each type has an icon, color, and name used in lists and badges."
    >
      {loadError ? (
        <p className="text-sm text-destructive" role="alert">
          {loadError}
        </p>
      ) : types === null ? (
        <p className="text-sm text-muted-foreground">Loading…</p>
      ) : (
        <div className="space-y-3">
          {types.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              No issue types yet. Add one to start categorizing issues.
            </p>
          ) : (
            <ul className="space-y-2">
              {types.map((type) => {
                const draft = drafts[type.id] ?? toDraft(type);
                const dirty = isDirty(type, draft);
                const trimmedName = draft.name.trim();
                const canSave =
                  dirty && trimmedName.length > 0 && busyId !== type.id;
                return (
                  <li
                    key={type.id}
                    className="flex flex-wrap items-center gap-2 rounded-md border bg-background px-2 py-2"
                  >
                    <IconButton
                      icon={draft.icon}
                      color={draft.color}
                      name={trimmedName || type.name}
                      onClick={() => setPickerOpenFor(type.id)}
                      disabled={busyId === type.id}
                      ariaLabel={`Choose icon for ${type.name}`}
                    />
                    <Input
                      aria-label={`Name for ${type.name}`}
                      value={draft.name}
                      onChange={(e) =>
                        updateDraft(type.id, { name: e.target.value })
                      }
                      maxLength={50}
                      disabled={busyId === type.id}
                      className="min-w-0 flex-1"
                    />
                    <div className="flex items-center gap-1">
                      <Button
                        type="button"
                        size="sm"
                        onClick={() => handleSaveRow(type)}
                        disabled={!canSave}
                      >
                        {busyId === type.id ? "Saving…" : "Save"}
                      </Button>
                      {dirty ? (
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          onClick={() => resetDraft(type)}
                          disabled={busyId === type.id}
                        >
                          Reset
                        </Button>
                      ) : null}
                      <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        aria-label={`Delete ${type.name}`}
                        onClick={() => handleDelete(type)}
                        disabled={busyId === type.id}
                        className="size-8 text-muted-foreground hover:text-destructive"
                      >
                        <Trash2 className="size-3.5" />
                      </Button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}

          {creating ? (
            <form
              onSubmit={handleCreate}
              className="space-y-2 rounded-md border border-dashed bg-muted/30 px-3 py-3"
              noValidate
            >
              <Label className="text-xs font-medium">New issue type</Label>
              <div className="flex flex-wrap items-center gap-2">
                <IconButton
                  icon={newIcon}
                  color={newColor}
                  name={newName || "New type"}
                  onClick={() => setPickerOpenFor("__new__")}
                  disabled={submittingNew}
                  ariaLabel="Choose icon for new issue type"
                />
                <Input
                  autoFocus
                  placeholder="Type name (e.g. Spike)"
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  maxLength={50}
                  disabled={submittingNew}
                  className="min-w-0 flex-1"
                />
                <Button
                  type="submit"
                  size="sm"
                  disabled={submittingNew || newName.trim().length === 0}
                >
                  {submittingNew ? "Adding…" : "Add"}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={cancelCreate}
                  disabled={submittingNew}
                >
                  Cancel
                </Button>
              </div>
              {createError ? (
                <p className="text-sm text-destructive" role="alert">
                  {createError}
                </p>
              ) : null}
            </form>
          ) : (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={startCreate}
              className="gap-1"
            >
              <Plus className="size-4" />
              Add issue type
            </Button>
          )}
        </div>
      )}

      {pickerDraft ? (
        <IssueTypeIconPickerDialog
          open={pickerOpenFor !== null}
          onOpenChange={(open) => {
            if (!open) setPickerOpenFor(null);
          }}
          initialIcon={pickerDraft.icon}
          initialColor={pickerDraft.color}
          initialName={pickerDraft.name}
          onSubmit={({ icon, color }) => {
            if (pickerOpenFor === "__new__") {
              setNewIcon(icon);
              setNewColor(color);
            } else if (pickerOpenFor) {
              updateDraft(pickerOpenFor, { icon, color });
            }
          }}
        />
      ) : null}
    </SectionCard>
  );
}

function IconButton({
  icon,
  color,
  name,
  onClick,
  disabled,
  ariaLabel,
}: {
  icon: string | null;
  color: string;
  name: string;
  onClick: () => void;
  disabled?: boolean;
  ariaLabel: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={ariaLabel}
      className={cn(
        "flex size-8 shrink-0 items-center justify-center rounded-md border border-input bg-background transition-colors",
        "hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        "disabled:cursor-not-allowed disabled:opacity-50",
      )}
    >
      <IssueTypeIcon icon={icon} color={color} name={name} size={20} />
    </button>
  );
}
