import { FileText } from "lucide-react";

import { Button } from "@/components/ui/button";
import { formatDateTime } from "@/lib/date-format";
import { cn } from "@/lib/utils";
import type { DocumentDTO } from "@/lib/validations/document-schema";

// Single doc row shared by the human Docs section and the Agent docs section:
// a file icon, the title + updated time (click to view), and hover Edit/Delete
// actions.
export function DocRow({
  doc,
  onView,
  onEdit,
  onDelete,
}: {
  doc: DocumentDTO;
  onView: () => void;
  onEdit: () => void;
  onDelete: () => void;
}) {
  return (
    <div className="group flex items-center gap-3 px-3 py-2">
      <FileText className="size-4 shrink-0 text-muted-foreground" />
      <button
        type="button"
        onClick={onView}
        className="min-w-0 flex-1 text-left"
      >
        <span className="block truncate text-sm font-medium">{doc.title}</span>
        <span className="block truncate text-xs text-muted-foreground">
          Updated {formatDateTime(doc.updatedAt)}
        </span>
      </button>
      <div
        className={cn(
          "flex shrink-0 items-center gap-1",
          "opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100",
        )}
      >
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="h-7 px-2 text-xs"
          onClick={onEdit}
        >
          Edit
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="h-7 px-2 text-xs text-muted-foreground hover:text-destructive"
          onClick={onDelete}
        >
          Delete
        </Button>
      </div>
    </div>
  );
}
