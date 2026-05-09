"use client";

import { useState } from "react";

import { Button } from "@/components/ui/button";
import type { ProjectDTO } from "@/lib/validations/project-schema";

import { DeleteProjectDialog } from "../delete-project-dialog";
import { SectionCard } from "./section-card";

type Props = {
  project: ProjectDTO;
};

export function DangerSection({ project }: Props) {
  const [deleteOpen, setDeleteOpen] = useState(false);

  return (
    <SectionCard
      id="danger"
      destructive
      title="Danger zone"
      description="Irreversible actions. Proceed with care."
    >
      <div className="flex items-start justify-between gap-3">
        <div className="space-y-1">
          <h3 className="text-sm font-medium">Delete this project</h3>
          <p className="text-xs text-muted-foreground">
            Permanently delete this project and all of its issues, sessions,
            and git worktrees. This action cannot be undone.
          </p>
        </div>
        <Button
          type="button"
          variant="destructive"
          size="sm"
          onClick={() => setDeleteOpen(true)}
        >
          Delete project
        </Button>
      </div>

      <DeleteProjectDialog
        open={deleteOpen}
        onOpenChange={setDeleteOpen}
        projectId={project.id}
        projectName={project.name}
      />
    </SectionCard>
  );
}
