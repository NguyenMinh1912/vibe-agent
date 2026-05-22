"use client";

import { createElement, useState } from "react";

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  IssueTypeIcon,
} from "@/components/ui";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  ISSUE_TYPE_COLORS,
  ISSUE_TYPE_ICON_NAMES,
  getIssueTypeIconComponent,
  type IssueTypeIconName,
} from "@/lib/issue-type-icons";
import { cn } from "@/lib/utils";

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initialIcon: string | null;
  initialColor: string;
  initialName: string;
  onSubmit: (next: { icon: string | null; color: string }) => void;
};

export function IssueTypeIconPickerDialog(props: Props) {
  // Keyed by the open-target identifier from the parent (via React `key`),
  // so each open mounts a fresh dialog seeded from the current row.
  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      {props.open ? <DialogBody {...props} /> : null}
    </Dialog>
  );
}

function DialogBody({
  onOpenChange,
  initialIcon,
  initialColor,
  initialName,
  onSubmit,
}: Props) {
  const [icon, setIcon] = useState<string | null>(initialIcon);
  const [color, setColor] = useState<string>(initialColor);

  function handleSave() {
    onSubmit({ icon, color });
    onOpenChange(false);
  }

  return (
    <DialogContent className="sm:max-w-md">
      <DialogHeader>
        <DialogTitle>Choose an icon</DialogTitle>
        <DialogDescription>
          Pick an icon and color for &ldquo;{initialName || "this type"}&rdquo;.
        </DialogDescription>
      </DialogHeader>

      <div className="flex items-center gap-3 rounded-md border bg-muted/30 px-3 py-2">
        <IssueTypeIcon
          icon={icon}
          color={color}
          name={initialName}
          size={28}
        />
        <div className="min-w-0">
          <p className="truncate text-sm font-medium">
            {initialName || "Preview"}
          </p>
          <p className="truncate text-xs text-muted-foreground">
            {icon ?? "No icon"} · {color}
          </p>
        </div>
      </div>

      <div className="space-y-2">
        <Label className="text-xs font-medium">Color</Label>
        <div className="flex flex-wrap items-center gap-1.5">
          {ISSUE_TYPE_COLORS.map((c) => {
            const active = c.toLowerCase() === color.toLowerCase();
            return (
              <button
                key={c}
                type="button"
                aria-label={`Color ${c}`}
                aria-pressed={active}
                onClick={() => setColor(c)}
                className={cn(
                  "size-6 rounded-md border border-border/40 transition-transform",
                  "hover:scale-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  active && "ring-2 ring-ring ring-offset-2 ring-offset-background",
                )}
                style={{ backgroundColor: c }}
              />
            );
          })}
          <Input
            type="color"
            aria-label="Custom color"
            value={color}
            onChange={(e) => setColor(e.target.value)}
            className="h-6 w-8 cursor-pointer rounded-md border border-input bg-transparent p-0.5"
          />
        </div>
      </div>

      <div className="space-y-2">
        <Label className="text-xs font-medium">Icon</Label>
        <div className="grid max-h-64 grid-cols-8 gap-1 overflow-y-auto rounded-md border bg-muted/20 p-2">
          <button
            type="button"
            onClick={() => setIcon(null)}
            aria-label="No icon"
            aria-pressed={icon === null}
            title="No icon"
            className={cn(
              "flex size-8 items-center justify-center rounded-md border border-transparent transition-colors",
              "hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
              icon === null && "border-ring bg-background",
            )}
          >
            <span className="text-xs font-medium text-muted-foreground">×</span>
          </button>
          {ISSUE_TYPE_ICON_NAMES.map((name) => (
            <IconOptionButton
              key={name}
              name={name}
              active={icon === name}
              color={color}
              onSelect={() => setIcon(name)}
            />
          ))}
        </div>
      </div>

      <DialogFooter>
        <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
          Cancel
        </Button>
        <Button type="button" onClick={handleSave}>
          Save
        </Button>
      </DialogFooter>
    </DialogContent>
  );
}

function IconOptionButton({
  name,
  active,
  color,
  onSelect,
}: {
  name: IssueTypeIconName;
  active: boolean;
  color: string;
  onSelect: () => void;
}) {
  const Icon = getIssueTypeIconComponent(name);
  if (!Icon) return null;
  return (
    <button
      type="button"
      onClick={onSelect}
      aria-label={name}
      aria-pressed={active}
      title={name}
      className={cn(
        "flex size-8 items-center justify-center rounded-md border border-transparent text-muted-foreground transition-colors",
        "hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        active && "border-ring bg-background",
      )}
      style={active ? { color, borderColor: color } : undefined}
    >
      {createElement(Icon, {
        className: "size-4",
        strokeWidth: 2.25,
      })}
    </button>
  );
}
