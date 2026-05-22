"use client";

import { Plus, X } from "lucide-react";
import { useEffect, useMemo, useState } from "react";

import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { IssueTypeIcon } from "@/components/ui/issue-type-icon";
import { PriorityIcon } from "@/components/ui/priority-icon";
import { StatusIcon } from "@/components/ui/status-icon";
import { listIssueTypesRequest } from "@/lib/api-client";
import {
  type BuilderField,
  type BuilderOperator,
  type BuilderRow,
  newRowId,
} from "@/lib/issue-search";
import { cn } from "@/lib/utils";
import type { IssueTypeDTO } from "@/lib/validations/issue-type-schema";
import type {
  IssuePriority,
  IssueStatus,
} from "@/lib/validations/issue-schema";

import {
  PRIORITY_LABEL_DB,
  PRIORITY_OPTIONS,
  STATUS_LABEL_DB,
  STATUS_OPTIONS,
  dbPriorityToIcon,
  dbStatusToIcon,
} from "./issue-display";

type FieldDef = {
  field: BuilderField;
  label: string;
  operators: BuilderOperator[];
  // Default operator chosen when the user adds this field as a new row.
  defaultOperator: BuilderOperator;
  valueKind: "status" | "priority" | "type" | "text" | "date" | "none";
};

const FIELD_DEFS: FieldDef[] = [
  {
    field: "status",
    label: "Status",
    operators: ["is", "is_not", "is_one_of", "is_not_one_of"],
    defaultOperator: "is_one_of",
    valueKind: "status",
  },
  {
    field: "priority",
    label: "Priority",
    operators: ["is", "is_not", "is_one_of", "is_not_one_of"],
    defaultOperator: "is_one_of",
    valueKind: "priority",
  },
  {
    field: "type",
    label: "Type",
    operators: [
      "is",
      "is_not",
      "is_one_of",
      "is_not_one_of",
      "is_empty",
      "is_not_empty",
    ],
    defaultOperator: "is_one_of",
    valueKind: "type",
  },
  {
    field: "title",
    label: "Title",
    operators: ["contains", "not_contains", "equals", "not_equals"],
    defaultOperator: "contains",
    valueKind: "text",
  },
  {
    field: "description",
    label: "Description",
    operators: [
      "contains",
      "not_contains",
      "is_empty",
      "is_not_empty",
    ],
    defaultOperator: "contains",
    valueKind: "text",
  },
  {
    field: "text",
    label: "Any text",
    operators: ["contains", "not_contains"],
    defaultOperator: "contains",
    valueKind: "text",
  },
  {
    field: "key",
    label: "Key",
    operators: ["equals", "is_one_of"],
    defaultOperator: "equals",
    valueKind: "text",
  },
  {
    field: "hasPR",
    label: "Has PR",
    operators: ["is_true", "is_false"],
    defaultOperator: "is_true",
    valueKind: "none",
  },
  {
    field: "created",
    label: "Created",
    operators: ["on", "before", "after", "on_or_before", "on_or_after"],
    defaultOperator: "after",
    valueKind: "date",
  },
  {
    field: "updated",
    label: "Updated",
    operators: ["on", "before", "after", "on_or_before", "on_or_after"],
    defaultOperator: "after",
    valueKind: "date",
  },
];

const FIELD_DEF_BY_KEY = new Map(FIELD_DEFS.map((f) => [f.field, f]));

const OPERATOR_LABEL: Record<BuilderOperator, string> = {
  is: "is",
  is_not: "is not",
  is_one_of: "is any of",
  is_not_one_of: "is none of",
  contains: "contains",
  not_contains: "does not contain",
  equals: "equals",
  not_equals: "does not equal",
  is_true: "is true",
  is_false: "is false",
  on: "on",
  before: "before",
  after: "after",
  on_or_before: "on or before",
  on_or_after: "on or after",
  is_empty: "is empty",
  is_not_empty: "is not empty",
};

// Operators that need a single value vs a list vs nothing.
function operatorArity(op: BuilderOperator): "none" | "single" | "list" {
  switch (op) {
    case "is_true":
    case "is_false":
    case "is_empty":
    case "is_not_empty":
      return "none";
    case "is_one_of":
    case "is_not_one_of":
      return "list";
    default:
      return "single";
  }
}

type Props = {
  projectId: string;
  rows: BuilderRow[];
  onChange: (rows: BuilderRow[]) => void;
};

export function IssueQueryBuilder({ projectId, rows, onChange }: Props) {
  const [issueTypes, setIssueTypes] = useState<IssueTypeDTO[]>([]);

  // Issue types are loaded lazily and shared across all rows. Failure is
  // silent — the row's value picker just shows an empty list, which is
  // recoverable (the user can switch to JQL mode).
  useEffect(() => {
    let cancelled = false;
    listIssueTypesRequest(projectId)
      .then((rows) => {
        if (!cancelled) setIssueTypes(rows);
      })
      .catch(() => {
        // Intentionally swallowed — see comment above.
      });
    return () => {
      cancelled = true;
    };
  }, [projectId]);

  function updateRow(id: string, patch: Partial<BuilderRow>) {
    onChange(rows.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  }

  function removeRow(id: string) {
    onChange(rows.filter((r) => r.id !== id));
  }

  function addRow(field: BuilderField) {
    const def = FIELD_DEF_BY_KEY.get(field);
    if (!def) return;
    const row: BuilderRow = {
      id: newRowId(),
      field,
      operator: def.defaultOperator,
      values: [],
    };
    onChange([...rows, row]);
  }

  return (
    <div className="space-y-2">
      {rows.length === 0 ? (
        <p className="text-xs text-muted-foreground">
          No filters yet. Click <span className="font-medium">Add filter</span>{" "}
          to narrow the issues this view shows.
        </p>
      ) : (
        <ul className="space-y-1.5">
          {rows.map((row) => (
            <li key={row.id}>
              <FilterRow
                row={row}
                issueTypes={issueTypes}
                onChange={(patch) => updateRow(row.id, patch)}
                onRemove={() => removeRow(row.id)}
              />
            </li>
          ))}
        </ul>
      )}
      <AddFilterButton
        // Only suggest fields that don't already have a row, mirroring
        // Linear — keeps the form short and avoids contradictory rows.
        usedFields={new Set(rows.map((r) => r.field))}
        onAdd={addRow}
      />
    </div>
  );
}

function FilterRow({
  row,
  issueTypes,
  onChange,
  onRemove,
}: {
  row: BuilderRow;
  issueTypes: IssueTypeDTO[];
  onChange: (patch: Partial<BuilderRow>) => void;
  onRemove: () => void;
}) {
  const def = FIELD_DEF_BY_KEY.get(row.field);
  if (!def) return null;
  const arity = operatorArity(row.operator);

  function handleOperatorChange(next: BuilderOperator) {
    const nextArity = operatorArity(next);
    // Trim values to fit the new operator's arity so we never serialize
    // stale values that the user can no longer see.
    let values = row.values;
    if (nextArity === "none") values = [];
    else if (nextArity === "single" && values.length > 1) values = [values[0]!];
    onChange({ operator: next, values });
  }

  return (
    <div className="flex flex-wrap items-center gap-1 rounded-md border border-border bg-muted/30 p-1 text-xs">
      <PillDropdown label={def.label} ariaLabel="Filter field">
        <DropdownMenuLabel>Field</DropdownMenuLabel>
        <DropdownMenuSeparator />
        {FIELD_DEFS.map((other) => (
          <DropdownMenuItem
            key={other.field}
            onSelect={() => {
              if (other.field === row.field) return;
              // Switching field invalidates the operator/value pair, so
              // reset both to whatever's appropriate for the new field.
              onChange({
                field: other.field,
                operator: other.defaultOperator,
                values: [],
              });
            }}
          >
            {other.label}
          </DropdownMenuItem>
        ))}
      </PillDropdown>

      <PillDropdown
        label={OPERATOR_LABEL[row.operator]}
        ariaLabel="Filter operator"
        muted
      >
        {def.operators.map((op) => (
          <DropdownMenuItem
            key={op}
            onSelect={() => handleOperatorChange(op)}
          >
            {OPERATOR_LABEL[op]}
          </DropdownMenuItem>
        ))}
      </PillDropdown>

      {arity !== "none" ? (
        <ValuePicker
          row={row}
          def={def}
          arity={arity}
          issueTypes={issueTypes}
          onChange={(values) => onChange({ values })}
        />
      ) : null}

      <button
        type="button"
        onClick={onRemove}
        aria-label="Remove filter"
        className="ml-auto inline-flex size-6 items-center justify-center rounded text-muted-foreground hover:bg-muted hover:text-foreground"
      >
        <X className="size-3.5" />
      </button>
    </div>
  );
}

function ValuePicker({
  row,
  def,
  arity,
  issueTypes,
  onChange,
}: {
  row: BuilderRow;
  def: FieldDef;
  arity: "single" | "list";
  issueTypes: IssueTypeDTO[];
  onChange: (values: string[]) => void;
}) {
  switch (def.valueKind) {
    case "status":
      return (
        <EnumValuePicker
          arity={arity}
          options={STATUS_OPTIONS.map((s) => ({
            id: s,
            label: STATUS_LABEL_DB[s],
            icon: <StatusIcon status={dbStatusToIcon(s as IssueStatus)} />,
          }))}
          values={row.values}
          onChange={onChange}
          placeholder="Select status…"
        />
      );
    case "priority":
      return (
        <EnumValuePicker
          arity={arity}
          options={PRIORITY_OPTIONS.map((p) => ({
            id: p,
            label: PRIORITY_LABEL_DB[p],
            icon: (
              <PriorityIcon priority={dbPriorityToIcon(p as IssuePriority)} />
            ),
          }))}
          values={row.values}
          onChange={onChange}
          placeholder="Select priority…"
        />
      );
    case "type":
      return (
        <EnumValuePicker
          arity={arity}
          options={issueTypes.map((t) => ({
            id: t.id,
            label: t.name,
            icon: (
              <IssueTypeIcon
                icon={t.icon}
                color={t.color}
                name={t.name}
                size={14}
              />
            ),
          }))}
          values={row.values}
          onChange={onChange}
          placeholder="Select type…"
        />
      );
    case "date":
      return (
        <Input
          type="date"
          value={row.values[0] ?? ""}
          onChange={(e) =>
            onChange(e.target.value ? [e.target.value] : [])
          }
          className="h-7 w-auto px-2 text-xs"
          aria-label="Date value"
        />
      );
    case "text":
      if (arity === "list") {
        // No friendly multi-input UI yet; fall back to a comma-separated
        // text field so power users can still write `IS ONE OF (a, b)`.
        return (
          <Input
            value={row.values.join(", ")}
            onChange={(e) =>
              onChange(
                e.target.value
                  .split(",")
                  .map((v) => v.trim())
                  .filter((v) => v.length > 0),
              )
            }
            placeholder="value1, value2"
            className="h-7 w-44 px-2 text-xs"
            aria-label="Filter values"
          />
        );
      }
      return (
        <Input
          value={row.values[0] ?? ""}
          onChange={(e) =>
            onChange(e.target.value ? [e.target.value] : [])
          }
          placeholder="value"
          className="h-7 w-44 px-2 text-xs"
          aria-label="Filter value"
        />
      );
    case "none":
      return null;
  }
}

type EnumOption = {
  id: string;
  label: string;
  icon?: React.ReactNode;
};

function EnumValuePicker({
  arity,
  options,
  values,
  onChange,
  placeholder,
}: {
  arity: "single" | "list";
  options: EnumOption[];
  values: string[];
  onChange: (values: string[]) => void;
  placeholder: string;
}) {
  const selected = useMemo(() => new Set(values), [values]);
  const summary = useMemo(() => {
    if (values.length === 0) return placeholder;
    if (values.length === 1) {
      return options.find((o) => o.id === values[0])?.label ?? values[0]!;
    }
    return `${values.length} selected`;
  }, [values, options, placeholder]);

  function toggle(id: string) {
    if (arity === "single") {
      onChange([id]);
      return;
    }
    const next = new Set(selected);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    onChange([...next]);
  }

  return (
    <PillDropdown label={summary} ariaLabel="Filter value">
      <DropdownMenuLabel>
        {arity === "list" ? "Select values" : "Select value"}
      </DropdownMenuLabel>
      <DropdownMenuSeparator />
      {options.length === 0 ? (
        <DropdownMenuItem disabled>No options</DropdownMenuItem>
      ) : arity === "list" ? (
        options.map((opt) => (
          <DropdownMenuCheckboxItem
            key={opt.id}
            checked={selected.has(opt.id)}
            onCheckedChange={() => toggle(opt.id)}
            onSelect={(e) => e.preventDefault()}
          >
            <span className="flex items-center gap-2">
              {opt.icon}
              {opt.label}
            </span>
          </DropdownMenuCheckboxItem>
        ))
      ) : (
        options.map((opt) => (
          <DropdownMenuItem key={opt.id} onSelect={() => toggle(opt.id)}>
            <span className="flex items-center gap-2">
              {opt.icon}
              {opt.label}
            </span>
          </DropdownMenuItem>
        ))
      )}
    </PillDropdown>
  );
}

function PillDropdown({
  label,
  ariaLabel,
  muted,
  children,
}: {
  label: string;
  ariaLabel: string;
  muted?: boolean;
  children: React.ReactNode;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          aria-label={ariaLabel}
          className={cn(
            "inline-flex h-7 items-center rounded px-2 text-xs transition-colors",
            "hover:bg-muted",
            muted ? "text-muted-foreground" : "font-medium text-foreground",
          )}
        >
          {label}
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="min-w-[10rem]">
        {children}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function AddFilterButton({
  usedFields,
  onAdd,
}: {
  usedFields: Set<BuilderField>;
  onAdd: (field: BuilderField) => void;
}) {
  const remaining = FIELD_DEFS.filter((f) => !usedFields.has(f.field));
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="h-7 gap-1 px-2 text-xs"
          disabled={remaining.length === 0}
        >
          <Plus className="size-3.5" />
          Add filter
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="min-w-[10rem]">
        <DropdownMenuLabel>Filter by</DropdownMenuLabel>
        <DropdownMenuSeparator />
        {remaining.map((f) => (
          <DropdownMenuItem key={f.field} onSelect={() => onAdd(f.field)}>
            {f.label}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
