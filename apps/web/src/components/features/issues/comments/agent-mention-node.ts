import { mergeAttributes, Node } from "@tiptap/core";
import { PluginKey } from "@tiptap/pm/state";
import { Suggestion, type SuggestionOptions } from "@tiptap/suggestion";

import { encodeAgentMention } from "@/lib/comments/mentions";

// Unique key so this Suggestion plugin doesn't collide with any other
// keyed Suggestion plugin in the same editor. Exported so the composer can
// tell whether the mention menu is open (to decide how to treat Escape).
export const AgentMentionPluginKey = new PluginKey<{ active: boolean }>(
  "agentMentionSuggestion",
);

export type AgentMentionItem = {
  /** Agent UUID — resolved against on the server, never the name. */
  id: string;
  /** Display name shown in the chip. */
  name: string;
};

type AgentMentionOptions = {
  HTMLAttributes: Record<string, unknown>;
  /**
   * When omitted the node is parse/render-only (so stored content still
   * renders) but `@` is not turned into a suggestion trigger.
   */
  suggestion: Omit<SuggestionOptions<AgentMentionItem>, "editor"> | null;
};

/**
 * Inline atomic node rendered as a `@<name>` chip. The agent's id is stored
 * in `data-agent-id` so the mention resolves to an exact agent even when two
 * agents share a display name. Serialised to text as the wire token
 * `[@Name](agent:<id>)` (see `encodeAgentMention`).
 */
export const AgentMention = Node.create<AgentMentionOptions>({
  name: "agentMention",

  group: "inline",
  inline: true,
  selectable: false,
  atom: true,

  addOptions() {
    return {
      HTMLAttributes: {},
      suggestion: null,
    };
  },

  addAttributes() {
    return {
      id: {
        default: null,
        parseHTML: (el) => el.getAttribute("data-agent-id"),
        renderHTML: (attrs) =>
          attrs.id ? { "data-agent-id": String(attrs.id) } : {},
      },
      name: {
        default: null,
        parseHTML: (el) => el.getAttribute("data-agent-name"),
        renderHTML: (attrs) =>
          attrs.name ? { "data-agent-name": String(attrs.name) } : {},
      },
    };
  },

  parseHTML() {
    return [{ tag: "span[data-agent-mention]" }];
  },

  renderHTML({ node, HTMLAttributes }) {
    const name = (node.attrs.name as string | null) ?? "";
    return [
      "span",
      mergeAttributes(
        { "data-agent-mention": "", class: "rte-agent-mention" },
        this.options.HTMLAttributes,
        HTMLAttributes,
      ),
      `@${name}`,
    ];
  },

  renderText({ node }) {
    const id = node.attrs.id as string | null;
    const name = (node.attrs.name as string | null) ?? "";
    return id ? encodeAgentMention(name, id) : `@${name}`;
  },

  addProseMirrorPlugins() {
    const suggestion = this.options.suggestion;
    if (!suggestion) return [];
    return [
      Suggestion({
        editor: this.editor,
        pluginKey: AgentMentionPluginKey,
        char: "@",
        allowSpaces: false,
        startOfLine: false,
        command: ({ editor, range, props }) => {
          // Replace the `@query` trigger range with the atomic mention node,
          // plus a trailing space so the cursor escapes the atom.
          editor
            .chain()
            .focus()
            .insertContentAt(range, [
              {
                type: "agentMention",
                attrs: { id: props.id, name: props.name },
              },
              { type: "text", text: " " },
            ])
            .run();
        },
        ...suggestion,
      }),
    ];
  },
});
