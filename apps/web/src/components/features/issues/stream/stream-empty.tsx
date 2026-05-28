export function StreamEmpty({ filtered }: { filtered: boolean }) {
  return (
    <div className="rounded-lg border border-dashed border-border/60 bg-muted/20 p-8 text-center text-sm text-muted-foreground">
      {filtered
        ? "No issues match the current filters."
        : "No issues yet. Create one to start the discussion."}
    </div>
  );
}
