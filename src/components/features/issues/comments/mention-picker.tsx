"use client";

import { Bot } from "lucide-react";
import { useEffect, useRef } from "react";

import {
  EXECUTION_MODE_LABEL,
  MODEL_LABEL,
} from "@/components/features/agents/agent-display";
import { cn } from "@/lib/utils";
import type { AgentDTO } from "@/lib/validations/agent-schema";

type Props = {
  agents: AgentDTO[];
  loading: boolean;
  highlighted: number;
  onHighlight: (index: number) => void;
  onSelect: (agent: AgentDTO) => void;
};

export function MentionPicker({
  agents,
  loading,
  highlighted,
  onHighlight,
  onSelect,
}: Props) {
  const listRef = useRef<HTMLUListElement>(null);

  // Keep the highlighted row in view as the user navigates with arrow keys.
  useEffect(() => {
    const list = listRef.current;
    if (!list) return;
    const item = list.children[highlighted] as HTMLElement | undefined;
    item?.scrollIntoView({ block: "nearest" });
  }, [highlighted]);

  return (
    <div
      className={cn(
        "absolute left-0 right-0 top-full z-20 mt-1 max-h-64 overflow-hidden rounded-md border border-border bg-popover shadow-md",
      )}
      // Prevent the textarea's onBlur from firing while clicking inside.
      onMouseDown={(e) => e.preventDefault()}
    >
      {loading ? (
        <p className="px-3 py-2 text-xs text-muted-foreground">
          Loading agents…
        </p>
      ) : agents.length === 0 ? (
        <p className="px-3 py-2 text-xs text-muted-foreground">
          No matching agents
        </p>
      ) : (
        <ul ref={listRef} className="max-h-64 overflow-y-auto py-1">
          {agents.map((agent, index) => (
            <li
              key={agent.id}
              role="option"
              aria-selected={index === highlighted}
              className={cn(
                "flex cursor-pointer items-center gap-2 px-3 py-1.5 text-sm",
                index === highlighted
                  ? "bg-accent text-accent-foreground"
                  : "hover:bg-accent/60",
              )}
              onMouseEnter={() => onHighlight(index)}
              onClick={() => onSelect(agent)}
            >
              <Bot className="size-4 shrink-0 text-muted-foreground" />
              <span className="truncate font-medium">{agent.name}</span>
              <span className="ml-auto truncate text-xs text-muted-foreground">
                {MODEL_LABEL[agent.model]} ·{" "}
                {EXECUTION_MODE_LABEL[agent.executionMode]}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
