"use client";

import { ReactRenderer } from "@tiptap/react";
import type {
  SuggestionKeyDownProps,
  SuggestionOptions,
  SuggestionProps,
} from "@tiptap/suggestion";

import { positionPopup } from "@/components/ui/rich-text-editor/suggestions";
import { listAgentsRequest } from "@/lib/api-client";

import type { AgentMentionItem } from "./agent-mention-node";
import {
  AgentMentionMenu,
  type AgentMentionMenuHandle,
} from "./agent-mention-menu";

type MenuProps = {
  items: AgentMentionItem[];
  loading: boolean;
  query: string;
  command: (item: AgentMentionItem) => void;
};

// Rank agents for a query: prefix matches first, then substring matches,
// preserving the source order within each bucket.
function filterAgents(
  agents: AgentMentionItem[],
  query: string,
): AgentMentionItem[] {
  const q = query.trim().toLowerCase();
  if (!q) return agents;
  const prefix: AgentMentionItem[] = [];
  const rest: AgentMentionItem[] = [];
  for (const a of agents) {
    const name = a.name.toLowerCase();
    if (name.startsWith(q)) prefix.push(a);
    else if (name.includes(q)) rest.push(a);
  }
  return [...prefix, ...rest];
}

/**
 * Suggestion config for the comment `@agent` picker. Agents are fetched once
 * (the list is small and rarely changes mid-session) and filtered locally as
 * the query changes.
 */
export function buildAgentMentionSuggestion(): Pick<
  SuggestionOptions<AgentMentionItem>,
  "items" | "render"
> {
  // Shared across the editor's lifetime — one fetch, reused by every `@`.
  let agentsPromise: Promise<AgentMentionItem[]> | null = null;
  function loadAgents(): Promise<AgentMentionItem[]> {
    if (!agentsPromise) {
      agentsPromise = listAgentsRequest({ pageSize: 100 })
        .then((items) => items.map((a) => ({ id: a.id, name: a.name })))
        .catch(() => []);
    }
    return agentsPromise;
  }

  return {
    // Items flow through the menu's React props (loaded async), so the
    // synchronous `items` hook just returns an empty stub to keep the
    // Suggestion plugin's "no items" branch from firing prematurely.
    items: () => [] as AgentMentionItem[],
    render: () => {
      let component: ReactRenderer<AgentMentionMenuHandle, MenuProps> | null =
        null;
      let popup: HTMLDivElement | null = null;
      let scrollHandler: (() => void) | null = null;
      let pointerGuard: ((e: PointerEvent) => void) | null = null;
      let keyGuard: ((e: KeyboardEvent) => void) | null = null;
      let loaded: AgentMentionItem[] = [];

      function position(props: SuggestionProps<AgentMentionItem>) {
        if (!popup) return;
        const rect = props.clientRect?.();
        if (!rect) return;
        positionPopup(popup, rect);
      }

      function renderItems(
        query: string,
        command: (item: AgentMentionItem) => void,
      ) {
        component?.updateProps({
          items: filterAgents(loaded, query),
          loading: false,
          query,
          command,
        });
      }

      return {
        onStart: (props: SuggestionProps<AgentMentionItem>) => {
          const commandFn = (item: AgentMentionItem) => props.command(item);

          component = new ReactRenderer(AgentMentionMenu, {
            props: {
              items: [],
              loading: true,
              query: props.query,
              command: commandFn,
            },
            editor: props.editor,
          });
          popup = document.createElement("div");
          popup.className = "rte-slash-popper";
          popup.appendChild(component.element);
          document.body.appendChild(popup);
          position(props);

          void loadAgents().then((items) => {
            loaded = items;
            renderItems(props.query, commandFn);
          });

          scrollHandler = () => position(props);
          window.addEventListener("scroll", scrollHandler, true);
          window.addEventListener("resize", scrollHandler);
          // Popup lives in document.body, so a containing Radix Dialog/Sheet
          // would otherwise dismiss on clicks here and on Escape before
          // ProseMirror gets them.
          pointerGuard = (e) => {
            if (popup && e.target instanceof Node && popup.contains(e.target)) {
              e.stopPropagation();
            }
          };
          keyGuard = (e) => {
            if (e.key === "Escape" || e.key === "Esc") {
              e.preventDefault();
            }
          };
          window.addEventListener("pointerdown", pointerGuard, true);
          window.addEventListener("keydown", keyGuard, true);
        },
        onUpdate: (props: SuggestionProps<AgentMentionItem>) => {
          if (!component) return;
          const commandFn = (item: AgentMentionItem) => props.command(item);
          renderItems(props.query, commandFn);
          position(props);
        },
        onKeyDown: (props: SuggestionKeyDownProps) => {
          if (!component) return false;
          if (props.event.key === "Escape") {
            popup?.remove();
            return true;
          }
          return component.ref?.onKeyDown(props.event) ?? false;
        },
        onExit: () => {
          if (scrollHandler) {
            window.removeEventListener("scroll", scrollHandler, true);
            window.removeEventListener("resize", scrollHandler);
            scrollHandler = null;
          }
          if (pointerGuard) {
            window.removeEventListener("pointerdown", pointerGuard, true);
            pointerGuard = null;
          }
          if (keyGuard) {
            window.removeEventListener("keydown", keyGuard, true);
            keyGuard = null;
          }
          popup?.remove();
          popup = null;
          component?.destroy();
          component = null;
        },
      };
    },
  };
}
