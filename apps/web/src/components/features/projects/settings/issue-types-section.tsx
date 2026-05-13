"use client";

import { Plus, Trash2 } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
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

import { SectionCard } from "./section-card";

type Props = {
  project: ProjectDTO;
};

type RowDraft = {
  name: string;
  color: string;
};

const DEFAULT_NEW_COLOR = "#6B7280";

function toDraft(type: IssueTypeDTO): RowDraft {
  return { name: type.name, color: type.color };
}

function isDirty(type: IssueTypeDTO, draft: RowDraft): boolean {
  return draft.name.trim() !== type.name || draft.color !== type.color;
}

export function IssueTypesSection({ project }: Props) {
  const [types, setTypes] = useState<IssueTypeDTO[] | null>(null);
  const [drafts, setDrafts] = useState<Record<string, RowDraft>>({});
  const [busyId, setBusyId] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [creating, setCreating] = useState(false);
  const [newName, setNewName] = useState("");
  const [newColor, setNewColor] = useState(DEFAULT_NEW_COLOR);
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
    const patch: { name?: string; color?: string } = {};
    const trimmed = draft.name.trim();
    if (trimmed !== type.name) patch.name = trimmed;
    if (draft.color !== type.color) patch.color = draft.color;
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
    setCreateError(null);
  }

  function cancelCreate() {
    setCreating(false);
    setNewName("");
    setNewColor(DEFAULT_NEW_COLOR);
    setCreateError(null);
  }

  async function handleCreate(e: FormEvent) {
    e.preventDefault();
    setCreateError(null);

    const parsed = CreateIssueTypeSchema.safeParse({
      name: newName,
      color: newColor,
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

  return (
    <SectionCard
      id="issue-types"
      title="Issue types"
      description="Categorize issues in this project. Each type has a name and a color used in lists and badges."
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
                    <input
                      type="color"
                      aria-label={`Color for ${type.name}`}
                      value={draft.color}
                      onChange={(e) =>
                        updateDraft(type.id, { color: e.target.value })
                      }
                      disabled={busyId === type.id}
                      className="h-8 w-8 cursor-pointer rounded border border-input bg-transparent p-0.5 disabled:cursor-not-allowed disabled:opacity-50"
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
                <input
                  type="color"
                  aria-label="Color for new issue type"
                  value={newColor}
                  onChange={(e) => setNewColor(e.target.value)}
                  disabled={submittingNew}
                  className="h-8 w-8 cursor-pointer rounded border border-input bg-transparent p-0.5 disabled:cursor-not-allowed disabled:opacity-50"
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
    </SectionCard>
  );
}
