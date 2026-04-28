import Link from "next/link";

import {
  Card,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import type { ProjectDTO } from "@/lib/validations/project-schema";

const dateFormat = new Intl.DateTimeFormat(undefined, {
  month: "short",
  day: "numeric",
  year: "numeric",
});

export function ProjectList({ projects }: { projects: ProjectDTO[] }) {
  return (
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
      {projects.map((project) => (
        <Link
          key={project.id}
          href={`/projects/${project.id}`}
          className="block rounded-lg transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <Card className="h-full hover:border-foreground/30 hover:bg-muted/30">
            <CardHeader>
              <div className="flex items-start gap-2">
                <span className="rounded bg-muted px-1.5 py-0.5 font-mono text-xs text-muted-foreground">
                  {project.key}
                </span>
                <CardTitle className="truncate text-base">
                  {project.name}
                </CardTitle>
              </div>
              <CardDescription className="truncate font-mono">
                {project.repoPath}
              </CardDescription>
              <p className="pt-1 text-xs text-muted-foreground">
                Created {dateFormat.format(new Date(project.createdAt))}
              </p>
            </CardHeader>
          </Card>
        </Link>
      ))}
    </div>
  );
}
