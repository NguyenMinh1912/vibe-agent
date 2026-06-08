"use client";

import { ArrowRight } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui";
import type { AgentTemplate } from "@/lib/agent-catalog";

import { AgentIconDisplay } from "./agent-icon-picker";
import { EXECUTION_MODE_LABEL } from "./agent-display";

type Props = {
  templates: readonly AgentTemplate[];
  // Opens the create form pre-filled from the chosen template.
  onUseTemplate: (template: AgentTemplate) => void;
  // When true (e.g. the provider has no models), the "Use template"
  // buttons are disabled — an agent can't be created without a model.
  disabled?: boolean;
};

export function AgentTemplateGallery({
  templates,
  onUseTemplate,
  disabled,
}: Props) {
  if (templates.length === 0) return null;

  return (
    <section className="space-y-3">
      <div>
        <h2 className="text-sm font-semibold tracking-tight">Templates</h2>
        <p className="text-xs text-muted-foreground">
          Pick a starting point — we&apos;ll pre-fill the create form with a
          prompt, execution mode, and model so you can tweak and go.
        </p>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {templates.map((template) => (
          <Card key={template.id} className="flex h-full flex-col">
            <CardHeader className="flex-1">
              <div className="flex items-start gap-2">
                <AgentIconDisplay
                  icon={template.icon ?? null}
                  className="mt-0.5 size-4 shrink-0"
                />
                <div className="min-w-0">
                  <CardTitle className="truncate text-base">
                    {template.name}
                  </CardTitle>
                  {template.title && template.title !== template.name ? (
                    <span className="block truncate text-xs font-normal text-muted-foreground">
                      {template.title}
                    </span>
                  ) : null}
                </div>
              </div>
              <CardDescription className="space-y-2 pt-1">
                <span className="block text-xs text-muted-foreground">
                  {template.description}
                </span>
                <span className="flex flex-wrap items-center gap-1.5">
                  <Badge variant="secondary" className="capitalize">
                    {template.category}
                  </Badge>
                  <Badge variant="outline">
                    {EXECUTION_MODE_LABEL[template.executionMode]}
                  </Badge>
                </span>
              </CardDescription>
            </CardHeader>
            <div className="px-6 pb-4">
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={disabled}
                onClick={() => onUseTemplate(template)}
              >
                Use template
                <ArrowRight className="size-3.5" />
              </Button>
            </div>
          </Card>
        ))}
      </div>
    </section>
  );
}
