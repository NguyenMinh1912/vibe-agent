import type { ProjectDTO } from "@/lib/validations/project-schema";

import { DangerSection } from "./danger-section";
import { EditorSection } from "./editor-section";
import { GeneralSection } from "./general-section";
import { IntegrationsSection } from "./integrations-section";
import { IssueTypesSection } from "./issue-types-section";
import { MembersSection } from "./members-section";
import { SessionsSection } from "./sessions-section";
import { SettingsSidebar } from "./settings-sidebar";
import { WorktreesSection } from "./worktrees-section";

type Props = {
  project: ProjectDTO;
};

export function ProjectSettings({ project }: Props) {
  return (
    <div className="flex flex-col gap-8 lg:flex-row lg:items-start">
      <aside className="lg:w-56 lg:shrink-0 lg:sticky lg:top-6 lg:self-start">
        <SettingsSidebar />
      </aside>
      <div className="min-w-0 flex-1 space-y-6">
        <GeneralSection project={project} />
        <MembersSection project={project} />
        <SessionsSection project={project} />
        <WorktreesSection project={project} />
        <EditorSection project={project} />
        <IssueTypesSection project={project} />
        <IntegrationsSection project={project} />
        <DangerSection project={project} />
      </div>
    </div>
  );
}
