"use client";

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui";
import type { AgentTemplate } from "@/lib/agent-catalog";
import type { AgentDTO } from "@/lib/validations/agent-schema";
import type { AiProviderDTO } from "@/lib/validations/ai-provider-schema";

import { AgentCreatePage } from "./agent-create-page";

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  provider: AiProviderDTO;
  template?: AgentTemplate;
  onCreated: (agent: AgentDTO) => void;
};

// Create-agent form in a dialog, scoped to a single provider. Opened from
// the provider detail page so the user never leaves it (VIBE-384).
export function NewAgentDialog({
  open,
  onOpenChange,
  provider,
  template,
  onCreated,
}: Props) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>
            {template ? `New agent from ${template.name}` : "New agent"}
          </DialogTitle>
          <DialogDescription>
            Define a reusable agent on{" "}
            <span className="font-medium text-foreground">{provider.name}</span>{" "}
            with a model, execution mode, and prompt.
          </DialogDescription>
        </DialogHeader>
        <AgentCreatePage
          // Re-mount when switching templates so the form resets cleanly.
          key={template?.id ?? "blank"}
          provider={provider}
          template={template}
          onCreated={(agent) => {
            onCreated(agent);
            onOpenChange(false);
          }}
          onCancel={() => onOpenChange(false)}
        />
      </DialogContent>
    </Dialog>
  );
}
